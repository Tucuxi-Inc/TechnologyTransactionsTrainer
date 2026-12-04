import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { rawTestContent, testContent } from '@/test-content';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { habitCard, stubContent, stubRaw, topicCard } from '@/engine/fixtures/stub-cards';
import type { GeneratePlan } from '@/engine/picker';
import { REASON } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';
import { KINDS, LENS_LINE, LENSES } from '@/engine/variety';
import {
  assembleScenario, colleagueFor, COUNTERPARTY_MAX, pointWithoutMadeUp, situationWithoutMadeUp, feedback, GivenSituationSchema, situationFrom, TITLE_FALLBACK_FORM, TITLE_FORM, titleFor, FEEDBACK_HEAD, FEEDBACK_LINE_MAX, GENERATE_TIMEOUT_MS, generatedProblems, generateScenario, POINT_KEYS, POINT_MAX_TOKENS, REASK_HEAD, reaskText, SHOWN_LEAD, shownPoint, shownSituation,
  pointProblems, pointPrompt, SITUATION_KEYS, SITUATION_MAX_TOKENS, situationProblems, situationPrompt, SituationSchema, withColleague,
  WrittenPointSchema,
} from '@/engine/generate';
import type { Attempt, GenerateProgress, Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import {
  ABOUT_AN_ANSWER, anchorChoice, KEPT_REFUSED_SAYS, repeatSays, leadInOf, LEAD_IN_MANY_SAYS, LEAD_IN_TELLS_SAYS, anchorLine, briefOnItsFace, labelsRepeat, LABEL_REPEAT_MIN, MADE_UP_WORDS, withoutMadeUp, lastSentenceTaken, leadInStays, leadInTells, sentencesOf, fieldName, INSTRUCTING_PHRASES, INSTRUCTS, ORDINARY_CAPITALS, pointFindings, pointNotMattering, PREMISE_OPENERS, sameWord, shownStems,
  PREMISE_SAYS, PREMISE_SAYS_PLAIN, REAL_COMPANY_SAYS, STANDARDS_NOT_PARTIES, ORDINARY_IN_AN_ASK, situationFindings, stemMeant, trimPremise, trimTaken, UNFINISHED_SAYS,
  withRelied,
} from '@/engine/generate-checks';
import { QUESTION_MAX, SECOND_LOOK_FALLBACK_FORM, SECOND_LOOK_TITLE_FORM, WORDS } from '@/engine/generate-shape';
import { DEAL_TYPES } from '@/engine/variety';
import { fit } from '@/engine/prompts';
import type { SituationDraft } from '@/engine/generate';
import { loadContent } from '@/content/load';
import { wholeSetRaw } from '@/content/whole-set';
import type { Finding } from '@/engine/generate-checks';
import { holdOf, holdsWord, isContraction, opensQuotation, sameForm, strayNames, tokens } from '@/engine/generate-checks';
import { COLLEAGUE_NAMES, COLLEAGUE_ROLES } from '@/engine/variety';
import { REAL_NAMES } from '@/engine/names';
import { OTHER_SCRIPT_PROBLEM } from '@/engine/script-check';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider, StructuredRequest } from '@/provider/types';
import type { ScriptEntry } from '@/provider/scripted';
import type { TriggerMark } from '@/content/orchestration';
import type { Content } from '@/content/load';
const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
/** The id the tests write under; the code picks its colleague from it. */
const ID = 'g-157';
const colleague = colleagueFor(ID);
/** The situation reply as a model would write it, and as the code completes it with the colleague. */
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
/** The deal type of the plan below: the device's title is made from it. */
const DEAL = 'API integration partnership';
const situation: Situation = situationFrom(reply, colleague, DEAL).situation;
/** A situation reply as models wrote it before the device wrote the title: these records hold a title and no counterparty. */
type Recorded = Omit<SituationReply, 'counterparty'> & { title: string };
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
/** A whole reply as a small local model wrote it, before the scenario was written in steps. */
type WholeReply = Situation & { points: Record<string, WrittenPoint> };
/** Run 1 of the controller's check, as the model wrote it. */
const run1 = only(import.meta.glob('./fixtures/generated-reply.bad.gemma.json', { eager: true, import: 'default' })) as WholeReply;
/** Run 2's reply number 4, as the model wrote it. */
const run2 = only(import.meta.glob('./fixtures/generated-reply.bad.local-run2.json', { eager: true, import: 'default' })) as WholeReply;
/** Run 3's fifth plan: its situation and its first point, as the model wrote them. */
const run3 = only(import.meta.glob('./fixtures/generated-point.bad.local-run3.json', { eager: true, import: 'default' })) as { situation: Situation; point: WrittenPoint };
/** Run 2 of the fifth check on the real cards: the situation reply that was kept, as the model wrote it. */
const run5 = only(import.meta.glob('./fixtures/generated-situation.bad.local-run5.json', { eager: true, import: 'default' })) as Recorded;
/** Check 7's sixth plan: the second situation reply, refused at round 4 for a role it took for names, as the model wrote it. */
const run7 = only(import.meta.glob('./fixtures/generated-situation.bad.local-run7.json', { eager: true, import: 'default' })) as Recorded;
const clone = <T,>(x: T): T => structuredClone(x);
/** The premise line as it stood before the card's own questions were pointed at: a record of past runs holds it. */
const PREMISE_SAYS_BEFORE = 'opens with a premise; ask the question alone, in one short sentence';
/** The lead-in rule's line for a lead-in that says "trade show": today's line, then the question's own words and the instruction to leave them out. */
const LEAD_TOLD = 'a sentence beside the question holds something the ask and the brief do not say ("trade", "show"); leave that sentence out';
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The path of a point's question and what the device says of its premise, as a pattern. */
const premisePath = (i: number) => new RegExp(`^points\\.${i}\\.question: ${escapeRe(PREMISE_SAYS)}$`);
/** The line sent back to the model for a name only the ask uses. */
const strayNameSays = (word: string) => strayLine(word.length > 20 ? `${word.slice(0, 20)}…` : word);
const strayLine = (word: string) => `names "${word}", which the brief and the facts never mention; say in the brief what ${word} is, or leave ${word} out of the message`;

/** A whole reply as its situation and its points, in key order, text unchanged. */
function split(r: WholeReply): { situation: Situation; points: WrittenPoint[] } {
  const { points: byKey, ...rest } = clone(r);
  const keys = Object.keys(byKey).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return { situation: rest, points: keys.map((k) => byKey[k]) };
}

const plan: GeneratePlan = {
  source: 'generate',
  level: 'guided',
  kind: 'routine',
  targets: [
    { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh },
    { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
    { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fits },
  ],
  industry: 'logistics platform',
  dealType: DEAL,
  topics: ['liability-caps'],
  contrastWith: null,
  lenses: ['stakes', 'assumptions', 'adversary'],
  anchor: 'who-else-is-affected',
};

/** The anchor card's trigger line the situation prompt gives for ID; checked against the card below. */
const LINE = anchorLine(plan, content, ID)!;
/** The first n words of a line, as written. */
const wordsFrom = (line: string, n: number) => line.split(/\s+/).slice(0, n).join(' ').replace(/[,.;:]$/, '');

const whole = (s: Situation, pts: WrittenPoint[], pl: GeneratePlan = plan) =>
  generatedProblems(assembleScenario(s, pts, pl, ID, 'scripted'), content, pl);
const stepProblems = (s: Situation, pts: WrittenPoint[], i: number, pl: GeneratePlan = plan) =>
  pointProblems({ point: pts[i], target: i, situation: s, plan: pl, content, kept: pts.slice(0, i).map((point, target) => ({ target, point })) });
const stepFindings = (s: Situation, pts: WrittenPoint[], i: number, pl: GeneratePlan = plan) =>
  pointFindings({ point: pts[i], target: i, situation: s, plan: pl, content, kept: pts.slice(0, i).map((point, target) => ({ target, point })) });

describe('assembling a written scenario', () => {
  test('a situation and three points, each as a model would write it, become a scenario the loader would accept, marked generated and unreviewed', () => {
    const s = assembleScenario(situation, points, plan, ID, 'scripted');
    expect(generatedProblems(s, content, plan)).toEqual([]);
    expect(s).toMatchObject({ source: 'generated', reviewed: false, generator_model: 'scripted', level: 'guided', id: ID, kind: 'routine' });
    expect(s.points.map((p) => [p.habit, p.target])).toEqual(plan.targets.map((t) => [t.habit, t.criterion]));
    expect(s.topics).toEqual(['liability-caps']);
    expect(s.facts.map((f) => [f.id, f.word, f.matters])).toEqual([
      ['f-who', 'who', 'yes'], ['f-what', 'what', 'most'], ['f-when', 'when', 'yes'],
      ['f-where', 'where', 'no'], ['f-why', 'why', 'yes'], ['f-how', 'how', 'yes'],
    ]);
    expect(s.suggestions[0]).toEqual({ id: 'sg-who', word: 'who', text: situation.facts.who.question, fact: 'f-who' });
    expect(s.points[0].notices).toEqual([points[0].key, points[0].second, points[0].third]);
    const labels = s.points.flatMap((p) => p.notices.map((n) => n.label));
    expect(labels.every((l) => l.charAt(0) === l.charAt(0).toUpperCase())).toBe(true);
    expect(content.withScenarios([s]).scenario(ID)).toBe(s);
    // Both replies parse as the call's shapes.
    expect(SituationSchema.safeParse(reply).success).toBe(true);
    for (const p of points) expect(WrittenPointSchema.safeParse(p).success).toBe(true);
  });

  test('the model cannot set what the code sets', () => {
    const sneaky = { ...situation, counterparty: reply.counterparty, reviewed: true, source: 'seed', id: 'evil', level: 'independent', kind: 'stakes', sample: {}, topics: ['x'], generator_model: 'x' } as never;
    const pts = points.map((p) => ({ ...p, habit: 'liability-caps', target: 'x', press: {} }) as never);
    const s = assembleScenario(sneaky, pts, plan, ID, 'm');
    expect(s).toMatchObject({ reviewed: false, source: 'generated', id: ID, level: 'guided', kind: 'routine', generator_model: 'm', topics: ['liability-caps'] });
    expect(s.points[0].habit).toBe(plan.targets[0].habit);
    expect(s.points[0].target).toBe(plan.targets[0].criterion);
    expect(s.points[0].press).toBeUndefined();
    expect(s.sample).toBeUndefined();
    // And the parsed replies drop what they may not carry.
    expect(Object.keys(SituationSchema.parse(sneaky))).not.toContain('reviewed');
    expect(Object.keys(WrittenPointSchema.parse(pts[0]))).not.toContain('habit');
  });

  test('labels are given sentence case by the code, whatever the model wrote', () => {
    const pts = clone(points);
    pts[0].key.label = 'named the teams who carry it after signing';
    pts[1].second.label = 'tied the 15th to the trade show';
    const s = assembleScenario(situation, pts, plan, ID, 'scripted');
    expect(s.points[0].notices[0].label).toBe('Named the teams who carry it after signing');
    expect(s.points[1].notices[1].label).toBe('Tied the 15th to the trade show');
  });

  test('a point with no third notice gives a point of two', () => {
    const pts = clone(points);
    delete pts[1].third;
    const s = assembleScenario(situation, pts, plan, ID, 'scripted');
    expect(s.points[1].notices).toHaveLength(2);
    expect(generatedProblems(s, content, plan)).toEqual([]);
  });
});

type SRow = { rule: string; edit: (s: Situation) => void; plan?: GeneratePlan; path: RegExp };
const SITUATION_ROWS: SRow[] = [
  { rule: 'a real name in the brief', edit: (s) => void (s.brief += ' Their last vendor was MICROSOFT.'), path: /^brief: names a real company \("Microsoft"\)/ },
  { rule: 'a cloud provider in a fact', edit: (s) => void (s.facts.where.text = 'The routing data sits with AWS in Virginia.'), path: /^facts\.3\.text: names a real company \("AWS"\)/ },
  { rule: '"wrong" in the brief', edit: (s) => void (s.brief += ' Ingrid thinks a cap is the wrong ask.'), path: /^brief: uses "wrong"/ },
  { rule: '"incorrect" in a fact', edit: (s) => void (s.facts.what.why = 'An incorrect route spoils nothing by itself.'), path: /^facts\.1\.why: uses "wrong" or "incorrect"/ },
  { rule: 'a changed fact that is a question word', edit: (s) => void (s.variant.changed_fact = 'how'), path: /^variant\.changed_fact: "how" is not a sentence/ },
  { rule: 'a changed fact under 20 characters', edit: (s) => void (s.variant.changed_fact = 'Loads cost more.'), path: /^variant\.changed_fact: / },
  {
    rule: "a brief that names another of the code's first names",
    edit: (s) => void (s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', "Ravi's team wants")),
    path: /^brief: names a different colleague \(Ravi\); the colleague who asks is Ingrid, the VP Partnerships$/,
  },
  {
    rule: "a brief that names another of the code's roles, in another case",
    edit: (s) => void (s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', 'Our head of sales wants')),
    path: /^brief: names a different colleague \(Head of Sales\); the colleague who asks is Ingrid, the VP Partnerships$/,
  },
  {
    rule: 'an ask that names a company the brief and the facts do not mention',
    edit: (s) => void (s.ask.text += ' I already told Brightway we would answer.'),
    path: /^ask\.text: names "Brightway", which the brief and the facts never mention; say in the brief what Brightway is, or leave Brightway out of the message$/,
  },
  {
    rule: "a brief that repeats six words of the anchor's trigger line, in another case and punctuation",
    edit: (s) => void (s.brief += ` ${wordsFrom(LINE, 6).toUpperCase().split(' ').join(', ')}!`),
    path: /^brief: repeats the description it was given \(".+"\); show the situation, do not describe it in those words$/,
  },
  {
    rule: "an ask that repeats six words of the anchor's trigger line",
    edit: (s) => void (s.ask.text += ` Honestly, ${wordsFrom(LINE, 6).toLowerCase()}.`),
    path: /^ask\.text: repeats the description it was given \(".+"\); show the situation, do not describe it in those words$/,
  },
  {
    rule: 'an ask naming "Andes" where the brief has only "and": a final "es" is not stripped from a word it does not pluralize',
    edit: (s) => void (s.ask.text += ' I told Andes we would answer.'),
    path: /^ask\.text: names "Andes", which the brief and the facts never mention; say in the brief what \w+ is/,
  },
  { rule: 'a draft note prompt that does not fit', edit: (s) => void (s.advise.good_points = Array.from({ length: 30 }, () => 'x'.repeat(200))), path: /^advise: the draft note prompt does not fit/ },
  { rule: 'a topic the content lacks', edit: () => {}, plan: { ...plan, topics: ['no-such-topic'] }, path: /^topics: topic no-such-topic is not a topic card/ },
  { rule: 'a brief that says what the learner needs to do', edit: (s) => void (s.brief += ' You need to decide whether to agree.'), path: /^brief: tells the reader what to do \("You need to"\)/ },
  { rule: 'a brief that says "you must"', edit: (s) => void (s.brief += ' Before anything else you must find out who pays.'), path: /^brief: tells the reader what to do \("you must"\)/ },
  { rule: 'a brief that says "you should"', edit: (s) => void (s.brief += ' You should weigh the date against the risk.'), path: /^brief: tells the reader what to do \("You should"\)/ },
  { rule: 'an ask that names "your task", any case', edit: (s) => void (s.ask.text += ' YOUR TASK is a quick yes.'), path: /^ask\.text: tells the reader what to do \("YOUR TASK"\)/ },
  { rule: 'an ask that names "your job"', edit: (s) => void (s.ask.text += ' Your job is to make this easy.'), path: /^ask\.text: tells the reader what to do \("Your job"\)/ },
  { rule: 'a fact stated whole in the brief, in another case', edit: (s) => void (s.brief += ` ${s.facts.when.text.toUpperCase()}`), path: /^brief: states the when fact in full/ },
  { rule: 'a fact stated whole in the ask, without its full stop', edit: (s) => void (s.ask.text = `${s.facts.how.text.replace(/\.$/, '')}, and they want no cap. Can we agree?`), path: /^ask\.text: states the how fact in full/ },
  {
    rule: 'an ask that narrates the message it holds (as measured)',
    edit: (s) => {
      s.ask = {
        name: 'Jonas', role: 'Marketing Director',
        text: "Jonas, our Marketing Director, messaged: 'I need the legal wording for the white-label license we're doing with Stratos Cloud. Can you get me a draft of the license grant and distribution rights by Thursday? I need to show the partners what they can sell tomorrow.'",
      };
    },
    path: /^ask\.text: is told about, not spoken; write only the words of the colleague's message$/,
  },
  {
    rule: "an ask that begins with the colleague's first name, with no quotation",
    edit: (s) => void (s.ask.text = `Ingrid needs a yes by the 15th. ${s.ask.text}`),
    path: /^ask\.text: is told about, not spoken; write only the words of the colleague's message$/,
  },
  {
    rule: "an ask that begins with the colleague's role, after a word such as \"our\", in another case",
    edit: (s) => void (s.ask.text = `Our vp partnerships needs a yes by the 15th. ${s.ask.text}`),
    path: /^ask\.text: is told about, not spoken; write only the words of the colleague's message$/,
  },
  {
    rule: 'an ask that holds "writes:" before a curly quotation mark, in capitals',
    edit: (s) => void (s.ask.text = `Here is the note. Tidewell's lawyer WRITES: “no cap on spoiled cargo.” ${s.ask.text}`),
    path: /^ask\.text: is told about, not spoken; write only the words of the colleague's message$/,
  },
  {
    rule: 'an ask that names, after "with", a company the brief does not, where the brief calls the other company by another name',
    edit: (s) => {
      s.brief += ' NexaFlow made a rival offer last month.';
      s.ask.text += ' Compare it with StratosCloud first.';
    },
    path: /^ask\.text: names "StratosCloud", which the brief and the facts never mention; say in the brief what \w+ is/,
  },
  {
    rule: "a brief that writes the company's name a second way, once (as measured)",
    edit: (s) => void (s.brief = "You are the Product Counsel for LuminaConnect, a company that provides an IoT platform for industrial monitoring. The company is currently negotiating a strategic partnership with NexusStream to integrate their predictive maintenance sensors into the LuminaConnect platform. NexusStream wants to be the exclusive provider of these sensors for all LumallyConnect industrial clients. The collaboration is intended to create a joint solution for factory automation. Hiroshi, the Chief Revenue Officer, has sent you the latest draft of the agreement."),
    path: /^brief: writes "LumallyConnect", a second form of "LuminaConnect"; write each name the same way every time$/,
  },
  {
    rule: "a brief that cuts the company's name short, in a possessive (as measured)",
    edit: (s) => void (s.brief = "You are product counsel for AegisFlow, a cybersecurity vendor that provides threat detection software. AegisFlow is entering into a professional services agreement with SentinelShield, a boutique security consulting firm. The deal involves a license for Aeg's platform and a suite of consulting services to help AegisFlow's clients integrate the technology. The sales team is pushing to close the deal quickly to meet a quarterly target, but the specific operational handoffs between AegisFlow\u2019s engineering team and SentinelShield\u2019s consultants haven't been formalized."),
    path: /^brief: writes "Aeg", a second form of "AegisFlow"; write each name the same way every time$/,
  },
  {
    rule: "a fact that cuts a name with an inner capital short, in a possessive",
    edit: (s) => {
      s.brief += ' The routes run on LuminaConnect sensors.';
      s.facts.who.text += " The claims lead at Lumin's office would hear of it first.";
    },
    path: /^facts\.0\.text: writes "Lumin", a second form of "LuminaConnect"; write each name the same way every time$/,
  },
];

type PRow = { rule: string; index: number; edit: (pts: WrittenPoint[], s: Situation) => void; path: RegExp };
const POINT_ROWS: PRow[] = [
  { rule: 'the loader: a label inside its question', index: 1, edit: (p) => void (p[1].question = `${p[1].key.label}, then what?`), path: /^points\.1: the label "Asked what the 15th is attached to" appears in its question/ },
  { rule: "the loader: a label inside the habit's nudge", index: 1, edit: (p) => void (p[1].third!.label = 'Something else depends on it'), path: /^points\.1: the label "Something else depends on it" appears in why-now's nudge/ },
  { rule: 'the loader: a label inside a smaller step', index: 0, edit: (p) => void (p[0].third!.label = 'Who writes the check'), path: /^points\.0: the label .* appears in who-else-is-affected's smaller step 1/ },
  { rule: '"wrong" in the reveal', index: 2, edit: (p) => void (p[2].reveal += ' A flat no is the Wrong move.'), path: /^points\.2\.reveal: uses "wrong"/ },
  { rule: '"incorrect" in the question', index: 0, edit: (p) => void (p[0].question = 'If a route is incorrect and a load spoils, who at Larkspur gets the first call?'), path: /^points\.0\.question: uses "wrong" or "incorrect"/ },
  { rule: '"wrong" in a label', index: 0, edit: (p) => void (p[0].second.label = 'Saw who pays when it goes wrong'), path: /^points\.0\.notices\.1\.label: uses "wrong"/ },
  { rule: 'a label ending "?"', index: 0, edit: (p) => void (p[0].second.label = 'Asked who pays?'), path: /^points\.0\.notices\.1\.label: a label is what the learner did, never a question/ },
  { rule: 'a question with two "?"', index: 1, edit: (p) => void (p[1].question = 'Why the 15th? What is it tied to?'), path: /^points\.1\.question: holds 2 question marks/ },
  { rule: 'a question with no "?"', index: 1, edit: (p) => void (p[1].question = 'Say what the 15th is tied to.'), path: /^points\.1\.question: holds 0 question marks/ },
  { rule: 'about an answer: "your answer"', index: 1, edit: (p) => void (p[1].question = 'What does your answer take for granted?'), path: /^points\.1\.question: is about an answer the learner has not given/ },
  { rule: 'about an answer: "Did you"', index: 1, edit: (p) => void (p[1].question = 'Did you address the deadline?'), path: /^points\.1\.question: is about an answer/ },
  { rule: 'about an answer: "your reply"', index: 0, edit: (p) => void (p[0].question = 'Where does Your Reply leave Larkspur exposed?'), path: /^points\.0\.question: is about an answer/ },
  { rule: 'about an answer: "what you said"', index: 2, edit: (p) => void (p[2].question = 'Was what you said about the condition enough for Tidewell?'), path: /^points\.2\.question: is about an answer/ },
  { rule: 'about an answer: "Have you"', index: 2, edit: (p) => void (p[2].question = 'Have you thought about a condition?'), path: /^points\.2\.question: is about an answer/ },
  { rule: 'a notice text starting "The learner"', index: 0, edit: (p) => void (p[0].second.text = 'The learner names the claims desk and finance.'), path: /^points\.0\.notices\.1\.text: is about the learner/ },
  { rule: 'a notice text starting "learner", any case', index: 2, edit: (p) => void (p[2].key.text = 'learner offers a yes with a condition.'), path: /^points\.2\.notices\.0\.text: is about the learner/ },
  { rule: 'a notice text with "the learner" inside', index: 2, edit: (p) => void (p[2].second.text = 'A strong reply from the learner keeps a stated limit on spoilage claims.'), path: /^points\.2\.notices\.1\.text: is about the learner/ },
  {
    rule: 'a question that names its answer ("Finance" in question and key, not in ask, brief or title)', index: 0,
    edit: (p) => {
      p[0].question = 'If a load spoils next spring, how would Finance cope with the claim?';
      p[0].key.text = 'Finance would pay a spoilage claim after signing, so it needs a say before anyone agrees.';
    },
    path: /^points\.0\.question: names its own answer \("finance" in the key notice/,
  },
  {
    rule: 'a reveal relying on a team the situation never mentions', index: 0,
    edit: (p, s) => {
      s.facts.who.text = "A spoilage claim would go to Larkspur's two-person claims desk. Larkspur's insurance does not cover cargo losses. Neither team has seen Tidewell's request.";
      s.facts.how.who_knows = 'Ingrid';
      s.facts.who.who_knows = 'The claims lead';
      p[0].reveal += ' The bill would go to Finance.';
    },
    path: /^points\.0\.reveal: relies on "Finance", which the situation does not mention/,
  },
  { rule: 'a weekday in a notice that the situation does not hold', index: 1, edit: (p) => void (p[1].second.text = "The 15th serves Ingrid's plan to announce the partnership at a trade show that Thursday."), path: /^points\.1\.notices\.1\.text: relies on "Thursday"/ },
  { rule: 'a notice equal to a fact\'s text', index: 2, edit: (p, s) => void (p[2].third!.text = ` ${s.facts.what.text.toUpperCase().replace(/\.$/, '')} `), path: /^points\.2\.notices\.2\.text: copies a fact/ },
  // A label equal to an earlier point's label is told once, by the line that names it (ruling P-5b).
  { rule: 'a notice repeated from an earlier point', index: 2, edit: (p) => void (p[2].third = { ...p[0].third! }), path: /^points\.2\.notices\.2\.label: repeats "Saw that our insurance does not cover cargo", a label of point 1; one observation is credited once/ },
  // Two key notices are never compared by the repeat rule, so the older line is the one that catches an equal key label.
  { rule: 'a key notice labelled as an earlier point\'s key notice', index: 1, edit: (p) => void (p[1].key = { ...p[1].key, label: ` ${p[0].key.label.toUpperCase()}` }), path: /^points\.1\.notices\.0\.label: repeats a notice written before it/ },
  { rule: 'a notice text repeated from an earlier point', index: 2, edit: (p) => void (p[2].third!.text = p[0].third!.text.toLowerCase()), path: /^points\.2\.notices\.2\.text: repeats a notice written before it/ },
  { rule: 'a notice repeated on its own point', index: 0, edit: (p) => void (p[0].third!.text = `  ${p[0].second.text.toUpperCase()}`), path: /^points\.0\.notices\.2\.text: repeats a notice written before it/ },
  { rule: 'a question asked at an earlier point', index: 2, edit: (p) => void (p[2].question = ` ${p[0].question.toUpperCase()}`), path: /^points\.2\.question: repeats an earlier point's question/ },
  { rule: 'a real name in a reveal', index: 1, edit: (p) => void (p[1].reveal += ' It is like the Salesforce deal.'), path: /^points\.1\.reveal: names a real company \("Salesforce"\)/ },
  { rule: 'a reading prompt that does not fit', index: 0, edit: (p) => void (p[0].third!.text = 'word '.repeat(400)), path: /^points\.0: the reading prompt does not fit/ },
  { rule: 'about an answer: "your response"', index: 1, edit: (p) => void (p[1].question = 'Given your response to the 15th, what would Tidewell do?'), path: /^points\.1\.question: is about an answer/ },
  { rule: 'about an answer: "your advice"', index: 2, edit: (p) => void (p[2].question = 'Given your advice, what would Ingrid need to say yes to Tidewell?'), path: /^points\.2\.question: is about an answer/ },
  { rule: 'about an answer: "Do you think you"', index: 0, edit: (p) => void (p[0].question = 'Do you think you know who at Larkspur pays for a spoiled load?'), path: /^points\.0\.question: is about an answer/ },
  { rule: 'a label of two words', index: 0, edit: (p) => void (p[0].second.label = 'Saw that'), path: /^points\.0\.notices\.1\.label: "Saw that" is under 3 words/ },
  { rule: 'a label of one word', index: 2, edit: (p) => void (p[2].third!.label = 'Identified'), path: /^points\.2\.notices\.2\.label: "Identified" is under 3 words/ },
  { rule: 'a label ending "..."', index: 1, edit: (p) => void (p[1].third!.label = "Saw that Tidewell's own date..."), path: /^points\.1\.notices\.2\.label: "Saw that Tidewell's own date\.\.\." ends with an ellipsis/ },
  { rule: 'a label ending "…"', index: 0, edit: (p) => void (p[0].key.label = 'Named the teams who carry it…'), path: /^points\.0\.notices\.0\.label: "Named the teams who carry it…" ends with an ellipsis/ },
  {
    rule: 'a question that tells the learner a fact the ask and brief do not hold', index: 0,
    edit: (p) => void (p[0].question = "A spoilage claim would go to Larkspur's claims desk; who else at Larkspur would have to deal with it?"),
    path: /^points\.0\.question: tells the learner the who fact \("a spoilage claim would go"\)/,
  },
  {
    rule: 'a question that names its answer after "U.S.", which does not end a sentence', index: 0,
    edit: (p) => {
      p[0].question = 'If a load spoils, which U.S. Finance team at Larkspur would carry the claim?';
      p[0].key.text = 'Finance would pay a spoilage claim after signing, so it needs a say before anyone agrees.';
    },
    path: /^points\.0\.question: names its own answer \("finance" in the key notice/,
  },
  {
    rule: "a question that repeats six words of its habit's nudge", index: 1,
    edit: (p) => void (p[1].question = 'A date usually exists because something else depends on it, so what is the 15th for?'),
    path: /^points\.1\.question: repeats a line the mentor says later \("a date usually exists because something"\)/,
  },
  {
    rule: 'a question that repeats six words of a smaller step, in another case and punctuation', index: 1,
    edit: (p) => void (p[1].question = 'WHAT happens, on the business side, if the signature comes after the 15th?'),
    path: /^points\.1\.question: repeats a line the mentor says later \("what happens on the business side"\)/,
  },
  {
    rule: 'a question that uses a date only a fact states, which the key notice names', index: 1,
    edit: (p) => {
      p[1].question = 'Ingrid wants this signed by the 15th. Why then, and not nearer September?';
      p[1].key.text = 'The 15th serves a plan of Ingrid\'s, while the date that matters to the partner falls in September.';
    },
    path: /^points\.1\.question: names its own answer \("september" in the key notice/,
  },
  { rule: 'a reveal that speaks about the mentor', index: 2, edit: (p) => void (p[2].reveal += ' The Mentor wants a stated sum here.'), path: /^points\.2\.reveal: speaks about the mentor; this is the mentor's own text$/ },
  { rule: 'a notice text that speaks about the mentor', index: 0, edit: (p) => void (p[0].second.text = 'What the mentor looks for is the claims desk and finance.'), path: /^points\.0\.notices\.1\.text: speaks about the mentor; this is the mentor's own text$/ },
  { rule: 'a label that speaks about the mentor', index: 1, edit: (p) => void (p[1].third!.label = 'Gave the mentor the later date'), path: /^points\.1\.notices\.2\.label: speaks about the mentor; this is the mentor's own text$/ },
  {
    rule: 'a question that carries a date only the when fact states (as measured)', index: 1,
    edit: (p, s) => {
      s.facts.when.text = "Tidewell wants it live by September 30, before its peak season, and its engineers have already built against Larkspur's test system.";
      p[1].question = 'Why is hitting the September 30th date so critical for Tidewell?';
    },
    path: /^points\.1\.question: tells the learner part of the when fact \("september", "30"\); the learner has to ask for it$/,
  },
  {
    rule: 'a question that carries an amount only the how fact states', index: 2,
    edit: (p) => void (p[2].question = 'Since one load is worth $300,000, how could we give Tidewell most of what it asks for and keep our exposure small?'),
    path: /^points\.2\.question: tells the learner part of the how fact \("300000"\); the learner has to ask for it$/,
  },
  {
    rule: 'a question that carries a name only a fact states', index: 0,
    edit: (p, s) => {
      s.facts.who.text += ' The claims desk reports to Odalys in Reno.';
      p[0].question = 'Say a load spoils next spring: would Odalys hear of it first, and who pays?';
    },
    path: /^points\.0\.question: tells the learner part of the who fact \("odalys"\); the learner has to ask for it$/,
  },
  {
    rule: 'a name the situation holds in neither number', index: 0,
    edit: (p, s) => {
      s.facts.how.text += ' Larkspur tracks Spoilage Rates by lane.';
      p[0].reveal += ' The Spoilage Ratio decides who pays.';
    },
    path: /^points\.0\.reveal: relies on "Ratio", which the situation does not mention/,
  },
  {
    rule: 'a question that carries a hyphened figure the when fact holds as the same whole token', index: 1,
    edit: (p, s) => {
      s.facts.when.text = "Tidewell wants a 30-day pilot before its peak season, and its engineers have already built against Larkspur's test system.";
      p[1].question = 'Ingrid wants this signed by the 15th. What would a 30-day trial change about that?';
    },
    path: /^points\.1\.question: tells the learner part of the when fact \("30-day"\); the learner has to ask for it$/,
  },
  {
    // Ruling T5-p: measured, "Who controls the 90-day implementation deadline…" against a fact's "90 days".
    rule: 'a question that carries a fact\'s figure and unit as a hyphened compound ("90 days" and "90-day")', index: 1,
    edit: (p, s) => {
      s.facts.when.text = "Tidewell wants it live by September 1, within 90 days, before its peak season, and its engineers have already built against Larkspur's test system.";
      p[1].question = 'Ingrid wants this signed by the 15th. Who controls the 90-day implementation deadline?';
    },
    path: /^points\.1\.question: tells the learner part of the when fact \("90-day"\); the learner has to ask for it$/,
  },
  {
    // Ruling T5-p: the row that once accepted "30-day slip" against "30 days' notice" is refused.
    rule: 'a question with "30-day" where the fact holds "30 days\' notice"', index: 1,
    edit: (p, s) => {
      s.facts.when.text = "Tidewell wants it live by September 1 in Q3 of FY27 on 30 days' notice, before its peak season, and its 3 engineers have already built against Larkspur's test system.";
      p[1].question = 'Ingrid wants this signed by the 15th. Would a 30-day slip into Q3 of FY27 or H1, or 2 or 3 weeks, matter to anyone?';
    },
    path: /^points\.1\.question: tells the learner part of the when fact \("30-day"\); the learner has to ask for it$/,
  },
  {
    rule: 'a question that carries a one-digit figure with a decimal point and a percent sign that only the how fact holds', index: 2,
    edit: (p, s) => {
      s.facts.how.text += ' Tidewell asks for a 2.5% fee credit.';
      p[2].question = 'Tidewell wants every spoilage claim covered. What could we offer in its place, besides a 2.5% credit?';
    },
    path: /^points\.2\.question: tells the learner part of the how fact \("2\.5%"\); the learner has to ask for it$/,
  },
  {
    rule: 'a question that opens with a premise (measured: "Given that")', index: 2,
    edit: (p) => void (p[2].question = 'Given that the partner is selling to government agencies and we want a royalty per unit, how would you structure the license?'),
    path: premisePath(2),
  },
  {
    rule: 'a question that opens with a premise (measured: "Considering")', index: 0,
    edit: (p) => void (p[0].question = "Considering the client's upcoming public IPO, what specific outcomes must be achieved during the implementation?"),
    path: premisePath(0),
  },
  {
    rule: 'a question that opens with "With" and a premise', index: 1,
    edit: (p) => void (p[1].question = 'With the deadline so close, what would you give up?'),
    path: premisePath(1),
  },
  {
    rule: 'a question that opens with a two-word premise, in capitals, after white space', index: 1,
    edit: (p) => void (p[1].question = '  IN LIGHT OF the trade show, why the 15th?'),
    path: premisePath(1),
  },
];

const DEFAULT_ROW_PLAN = plan;

describe('the device checks each step, and the whole the same way', () => {
  test.each(SITUATION_ROWS)('a situation that breaks the rule "$rule" is refused, by path, at the step and in the whole', (row) => {
    const s = clone(situation);
    row.edit(s);
    const pl = row.plan ?? DEFAULT_ROW_PLAN;
    const step = situationProblems(s, pl, content, ID);
    expect(step.some((p) => row.path.test(p)), step.join('\n')).toBe(true);
    const all = whole(s, points, pl);
    expect(all.some((p) => row.path.test(p)), all.join('\n')).toBe(true);
  });

  test.each(POINT_ROWS)('a point that breaks the rule "$rule" is refused, by path, at the step and in the whole', (row) => {
    const s = clone(situation);
    const pts = clone(points);
    row.edit(pts, s);
    const step = stepProblems(s, pts, row.index);
    expect(step.some((p) => row.path.test(p)), step.join('\n')).toBe(true);
    expect(step.every((p) => p.startsWith(`points.${row.index}`)), step.join('\n')).toBe(true);
    const all = whole(s, pts);
    expect(all.some((p) => row.path.test(p)), all.join('\n')).toBe(true);
  });

  // R-BI: a key notice that shares a run of five words with a fact marked as not mattering is not refused; the attempt records it.
  describe('a key notice that rests on a fact marked as not mattering (R-BI)', () => {
    const KEY = 'The draft names Delaware law and courts, and the teams who would live with the term have not been asked.';
    const FOUND = [{ fact: 'where', run: 'the draft names delaware law' }];
    const sharing = () => {
      const pts = clone(points);
      pts[0].key.text = KEY;
      return pts;
    };

    test('is no refusal at the step, in the whole or in what a re-ask would say; the device still finds it', () => {
      const pts = sharing();
      expect(situation.facts.where.matters).toBe(false);
      const step = stepFindings(situation, pts, 0);
      expect(step.map((f) => f.problem).filter((p) => /not mattering/.test(p)), 'at the step').toEqual([]);
      expect(step.map((f) => f.says ?? '').filter((p) => /not mattering/.test(p)), 'what the writer is told').toEqual([]);
      expect(stepProblems(situation, pts, 0), 'the point is clean').toEqual([]);
      expect(whole(situation, pts), 'the whole is clean').toEqual([]);
      expect(pointNotMattering({ point: pts[0], target: 0, situation, plan, content, kept: [] })).toEqual(FOUND);
      expect(pointNotMattering({ point: points[0], target: 0, situation, plan, content, kept: [] }), 'a key that shares no run finds nothing').toEqual([]);
    });

    test('the attempt records it, and the point is kept at its first reply: no re-ask, no dropped point, no lost plan', async () => {
      const script = good();
      script[1] = { purpose: 'generate_point', reply: sharing()[0] };
      const attempts: Attempt[] = [];
      const p = new ScriptedProvider(script);
      const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
      expect(r.ok).toBe(true);
      expect(r.ok && r.value.dropped).toEqual([]);
      expect(r.ok && r.value.scenario.points).toHaveLength(3);
      expect(p.calls).toHaveLength(4);
      const first = attempts.filter((a) => a.step === 'point' && a.n === 1);
      expect(first.map(({ ms: _, ...a }) => a)).toEqual([{ step: 'point', n: 1, ok: true, problems: [], restsOnNotMattering: FOUND }]);
      // Absent on every attempt that found nothing.
      expect(attempts.filter((a) => a.n !== 1).every((a) => !('restsOnNotMattering' in a))).toBe(true);
    });
  });

  test('a reply that shares the run and is refused for another reason, then kept still sharing it: both attempts record it, and the refusal and the re-ask hold only the other reason', async () => {
    const run = 'the draft names delaware law';
    const key = 'The draft names Delaware law and courts, and the teams who would live with the term have not been asked.';
    const refused = clone(badPoint(0));
    refused.key.text = key;
    const kept = clone(points[0]);
    kept.key.text = key;
    const script = good();
    script.splice(1, 1, { purpose: 'generate_point', reply: refused }, { purpose: 'generate_point', reply: kept });
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider(script);
    const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
    expect(r.ok).toBe(true);
    const first = attempts.filter((a) => a.step === 'point' && a.n === 1);
    expect(first.map((a) => a.ok)).toEqual([false, true]);
    expect(first.map((a) => a.restsOnNotMattering)).toEqual([[{ fact: 'where', run }], [{ fact: 'where', run }]]);
    expect(first[0].problems.length).toBe(1);
    expect(first[0].problems.join('\n')).not.toMatch(/not mattering/);
    expect(first[0].problems[0]).toMatch(/^points\.0\.notices\.1\.text:/);
    const calls = p.calls.filter((c) => c.purpose === 'generate_point');
    expect(calls[1].user).not.toBe(calls[0].user);
    expect(calls[1].user).not.toMatch(/not mattering/);
  });

  test('a situation and points that passed each step make a whole that is clean', () => {
    expect(situationProblems(situation, plan, content, ID)).toEqual([]);
    for (let i = 0; i < points.length; i++) expect(stepProblems(situation, points, i)).toEqual([]);
    expect(whole(situation, points)).toEqual([]);
  });

  type Fine = { rule: string; edit: (pts: WrittenPoint[], s: Situation) => void };
  const FINE: Fine[] = [
    { rule: 'a question about "your finance team" is not about an answer', edit: (p) => void (p[0].question = 'Is your finance team able to carry an uncapped spoilage claim?') },
    {
      rule: 'a company named in the brief may be in the question and the key',
      edit: (p) => {
        p[2].question = 'What could we offer Tidewell Cold Chain that it would find hard to refuse?';
        p[2].key.text = 'A middle path for Tidewell Cold Chain is a yes with a condition: Larkspur agrees once a stated term changes.';
      },
    },
    {
      rule: 'a possessive in the brief counts as the name',
      edit: (p, s) => {
        s.brief = "You are product counsel at a logistics platform that plans delivery routes for trucking companies. Ingrid, Head of Partnerships, wants to sign an API integration partnership with Tidewell Cold Chain, a refrigerated trucking company, by the 15th. Tidewell's lawyer wants unlimited liability for spoiled cargo whenever Larkspur's routing service fails.";
        p[0].key.text = 'The people at Larkspur who would live with an uncapped spoilage term are not the ones negotiating it, and they need a say first.';
      },
    },
    {
      rule: 'a word shared only at the start of a sentence is not a name',
      edit: (p) => {
        p[0].question = 'Ingrid wants a yes by the 15th. Insurance aside, who at Larkspur would deal with a spoiled load?';
        p[0].key.text = 'Insurance does not stand behind a spoilage claim here, so the teams who would field and pay one need a say before anyone agrees.';
      },
    },
    { rule: 'a team the situation mentions in lower case', edit: (p) => void (p[0].reveal += ' The bill would go to Finance.') },
    { rule: 'an acronym and an ordinary contract word', edit: (p) => void (p[2].reveal += ' Write the limit into the Vendor schedule, and let the EBITDA forecast allow for it.') },
    { rule: 'a figure the reveal proposes', edit: (p) => void (p[2].reveal += ' A limit of $500,000 would cover more than one load.') },
    { rule: "the habit card's own name", edit: (p) => void (p[0].reveal += ' That is the point of Who Else Is Affected.') },
    { rule: 'a name beside an em dash, held by the situation', edit: (p) => void (p[0].question = 'If a load spoils, who at Larkspur—or at Tidewell—gets the first call, and who pays?') },
    { rule: 'a name beside a slash, held by the situation', edit: (p) => void (p[0].reveal += ' How Larkspur/Tidewell share a loss is for later.') },
    {
      rule: 'a name the brief writes only beside a dash',
      edit: (p, s) => {
        s.brief += " The redline came from Tidewell's outside firm—Halloran.";
        p[2].reveal += ' Send the counter-offer to Halloran.';
      },
    },
    { rule: "a weekday the card's own smaller step uses, in a reveal", edit: (p) => void (p[1].reveal += ' Signing the Monday after would cost Ingrid little.') },
    { rule: '"United States" practice', edit: (p) => void (p[2].reveal += ' Under United States practice a stated sum is usual.') },
    { rule: 'lower-case "march" as an ordinary word', edit: (p) => void (p[0].reveal += ' The claims desk would march the claim straight to finance.') },
    { rule: 'lower-case "august" as an ordinary word', edit: (p) => void (p[0].reveal += ' Paying it would be an august duty for finance.') },
    {
      rule: 'a run of words a question shares with a fact, when the brief holds it too',
      edit: (p, s) => {
        s.brief += ' The API only suggests routes to the drivers.';
        p[2].question = 'The API only suggests routes, so how could we give Tidewell most of what it asks for and keep our exposure small?';
      },
    },
    { rule: 'a brief that names the colleague by role only, in another case', edit: (_, s) => void (s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', 'Our vp partnerships wants')) },
    { rule: 'a brief that names the colleague by first name only', edit: (_, s) => void (s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', "Ingrid's team wants")) },
    { rule: 'a brief whose asker has a name and a role the code does not keep', edit: (_, s) => void (s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', 'Owen, our head of partnerships, wants')) },
    { rule: 'a brief that names nobody at all', edit: (_, s) => void (s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', 'Our company wants')) },
    {
      rule: "an ask signed with the colleague's own name and role, under a brief and facts that name neither",
      edit: (_, s) => {
        s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', 'Our company wants').replace('integration partnership', 'integration deal');
        s.facts.why.text = "The date is for a logistics trade show on the 18th. Nothing in Tidewell's draft depends on that date.";
        s.facts.why.why = 'It shows the date belongs to a plan of ours, not to anything Tidewell needs.';
        s.facts.how.text = "The deal pays Larkspur about $240,000 a year. One refrigerated load of Tidewell's can be worth $300,000.";
        // Of what the rule reads, only the colleague's own name and role hold these words.
        expect(JSON.stringify([s.brief, Object.values(s.facts).map((f) => [f.text, f.why])])).not.toMatch(/ingrid|partnership/i);
        s.ask.text += ' Thanks, Ingrid, VP Partnerships.';
      },
    },
    {
      rule: 'an ask naming in the plural what the brief names in the singular: Rates and Rate, Boxes and Box, Branches and Branch',
      edit: (_, s) => {
        s.brief += ' Larkspur reports one Spoilage Rate, ships each Sensor Box and runs a Midwest Branch.';
        s.ask.text += ' Tidewell asked about our Spoilage Rates, our Sensor Boxes and both Midwest Branches.';
      },
    },
    { rule: "an ask that shares five words with the anchor's trigger line", edit: (_, s) => void (s.ask.text += ` Then: ${wordsFrom(LINE, 5).toLowerCase()}.`) },
    {
      rule: 'a question that carries a date the ask states',
      edit: (p, s) => {
        s.facts.when.text = "Tidewell wants it live by September 30, before its peak season, and its engineers have already built against Larkspur's test system.";
        s.ask.text = s.ask.text.replace('sign by the 15th', 'sign well before September 30');
        p[1].question = 'Why is hitting the September 30th date so critical for Tidewell?';
      },
    },
    { rule: 'a question that shares only ordinary words with a fact', edit: (p) => void (p[0].question = 'If a spoilage claim came in, who at Larkspur would handle it, and who would pay?') },
    {
      // The how fact capitalizes "Spoilage"; point 3's question says "spoilage claim" in lower case, which is no name.
      rule: 'a name the point writes in the singular and the situation in the plural',
      edit: (p, s) => {
        s.facts.how.text += ' Larkspur tracks Spoilage Rates by lane.';
        p[0].reveal += ' The Spoilage Rate decides who pays.';
      },
    },
    {
      rule: 'a name the point writes in the plural and the situation in the singular',
      edit: (p, s) => {
        s.facts.how.text += ' Larkspur tracks a Spoilage Rate for each lane.';
        p[0].reveal += ' The Spoilage Rates decide who pays.';
      },
    },
    {
      rule: 'a question that says in lower case a word a fact capitalizes in mid-sentence: "the date" and "the Go-Live Date"',
      edit: (p, s) => {
        s.facts.when.text = "Tidewell wants it live by September 1, before the Go-Live Date its board set, and its engineers have already built against Larkspur's test system.";
        p[1].question = 'What is the date attached to?';
      },
    },
    {
      rule: 'a question that says in lower case words a fact capitalizes: "finance" and "master services agreement"',
      edit: (p, s) => {
        s.facts.who.text = s.facts.who.text.replace('and finance would pay it', 'and Finance would pay it under the Master Services Agreement');
        p[0].question = 'Say a load spoils next spring: who at Larkspur gets the first call, and would finance carry it under our master services agreement?';
      },
    },
    {
      rule: 'a question with "Q3", "FY27", "H1" and a one-digit figure both hold, where the fact holds "Q3", "FY27" and "30" with no unit after it',
      edit: (p, s) => {
        s.facts.when.text = "Tidewell wants it live by September 1 in Q3 of FY27 with 30 trucks, before its peak season, and its 3 engineers have already built against Larkspur's test system.";
        p[1].question = 'Ingrid wants this signed by the 15th. Would a 30-day slip into Q3 of FY27 or H1, or 2 or 3 weeks, matter to anyone?';
      },
    },
    {
      rule: 'a question with "90-day" where the ask already says "90 days" (T5-p: told, so not a handover)',
      edit: (p, s) => {
        s.facts.when.text = "Tidewell wants it live by September 1, within 90 days, before its peak season, and its engineers have already built against Larkspur's test system.";
        s.ask.text += ' They gave us 90 days.';
        p[1].question = 'Ingrid wants this signed by the 15th. Who controls the 90-day deadline?';
      },
    },
    {
      rule: 'a question that carries a name only a fact and the title state',
      edit: (p, s) => {
        s.facts.who.text += ' The claims desk reports to Odalys in Reno.';
        s.title = 'Odalys and the spoiled-load clause';
        p[0].question = 'Say a load spoils next spring: would Odalys hear of it first, and who pays?';
      },
    },
    { rule: 'a question that opens with a hypothetical, which is not a premise', edit: (p) => void (p[1].question = 'If a breach happens next year, who gets the first call?') },
    // "With" opens a premise only when no question word follows it: "With whom…" is the question itself.
    { rule: 'a question that opens "With whom"', edit: (p) => void (p[0].question = 'With whom would you check this?') },
    { rule: "an ask that ends with the colleague's first name", edit: (_, s) => void (s.ask.text += ' Thanks, Ingrid.') },
    {
      rule: 'an ask that ends "Thanks, Jonas", from Jonas',
      edit: (_, s) => {
        s.ask = { ...s.ask, name: 'Jonas', role: 'Marketing Director', text: `${s.ask.text} Thanks, Jonas` };
        s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', 'Jonas, Marketing Director, wants');
      },
    },
    {
      rule: 'an ask that quotes the other side without narrating its own message',
      edit: (_, s) => void (s.ask.text += " Their note said the term is 'standard'."),
    },
    { rule: 'a role after "their", as measured', edit: (_, s) => void (s.ask.text += ' They are insisting on an executive-level engagement for their Lead Security Architect.') },
    {
      rule: 'a common noun after "our", where the brief says it in lower case and in the singular',
      edit: (_, s) => {
        // "Fees" and "fee" are not the same word (a bare "s" comes off only with four letters left), and nothing else says "fees".
        s.facts.how.why = 'One spoiled load could cost more than a year of the deal brings in, so an uncapped term could outweigh the deal.';
        s.brief += ' Larkspur charges Tidewell a platform fee.';
        s.ask.text += ' Could we waive our Platform Fees instead?';
        expect(JSON.stringify([s.brief, Object.values(s.facts).map((f) => [f.text, f.why])])).not.toMatch(/\bfees\b/i);
      },
    },
    {
      rule: 'a question naming, in the plural, what the brief names in the singular',
      edit: (p, s) => {
        s.brief += ' Larkspur reports one Spoilage Rate to partners.';
        p[0].question = 'If the Spoilage Rates rise, who at Larkspur gets the first call, and who pays?';
        p[0].key.text = 'Rising Spoilage Rates would land on people who are not negotiating this, and they need a say before anyone agrees to it.';
      },
    },
    {
      rule: "an ask whose only capitalized words are a weekday and the other company's name as the brief writes it",
      edit: (_, s) => void (s.ask.text = 'They want us fully liable, no cap, for spoiled cargo. I told Tidewell we would answer by Thursday. Can we just agree?'),
    },
    { rule: 'a question that shares five words with a smaller step', edit: (p) => void (p[1].question = 'What happens on the business calendar if the signature slips past the 15th?') },
    {
      rule: 'a key notice that shares five words with a fact that matters',
      edit: (p) => void (p[0].key.text = 'A spoilage claim would go to people who were never asked, so they need a say before anyone agrees to it.'),
    },
    {
      rule: 'a question that uses a date the ask states, which the key notice names',
      edit: (p, s) => {
        s.ask.text = s.ask.text.replace('sign by the 15th', 'sign by September 12');
        p[1].question = 'Ingrid wants this signed by September 12. Why that date, and not the week after?';
        p[1].key.text = 'September 12 was chosen for a reason, and how firmly to hold it depends on what it serves and whose need it is.';
      },
    },
    {
      rule: 'a company written in full and then by its first word, three times',
      edit: (_, s) => void (s.brief += " The drivers' app is made by Vanguard Games. Larkspur pays Vanguard monthly, and Vanguard hosts it; Vanguard has seen the draft."),
    },
    { rule: 'two parties whose names share a start', edit: (_, s) => void (s.brief += ' The sensors come from NexusFlow, and NexusStream resells them. Neither NexusFlow nor NexusStream has seen the draft.') },
    { rule: 'a name that begins another, each used more than once', edit: (_, s) => void (s.brief += ' Larkspur buys hosting from Stratos and storage from StratosCloud. Both Stratos and StratosCloud have signed its terms.') },
    { rule: 'a role beside a team word: Engineer and Engineering', edit: (_, s) => void (s.brief += ' Our Engineering group has one Engineer on it.') },
    { rule: 'a role beside a team word: Partner and Partnerships', edit: (_, s) => void (s.brief += ' The Partnerships group asked one Partner to look.') },
    { rule: 'a role beside a team word: Office and Officer', edit: (_, s) => void (s.brief += ' The Officer on call sits in the Office downstairs.') },
    { rule: 'a role beside a team word: Secure and Security', edit: (_, s) => void (s.brief += ' The Security group signed the Secure handling note.') },
    { rule: 'a short form that is the first part of a name with an inner capital (as measured: Zenith)', edit: (_, s) => void (s.brief += ' ZenithSystems sells the sensors; it was rebranded under the Zenith name last year.') },
    { rule: 'a short form in a possessive (as measured: Nebula)', edit: (_, s) => void (s.brief += " NebulaStream hosts the maps, and Nebula's survival depends on this deal.") },
    { rule: 'the first part of AegisFlow, once', edit: (_, s) => void (s.brief += ' AegisFlow supplies the alerts, and the Aegis name is on each of them.') },
    { rule: 'two names with an inner capital a letter or two apart, each used twice', edit: (_, s) => void (s.brief += ' NovaLink and NovaLine both bid. Larkspur prefers NovaLink to NovaLine.') },
  ];

  test.each(FINE)('not refused: $rule', (row) => {
    const s = clone(situation);
    const pts = clone(points);
    row.edit(pts, s);
    expect(situationProblems(s, plan, content, ID)).toEqual([]);
    for (let i = 0; i < pts.length; i++) expect(stepProblems(s, pts, i)).toEqual([]);
    expect(whole(s, pts)).toEqual([]);
  });

  test('a question may share six words with the nudge when a stem the prompt shows holds the same run; without that stem it is refused', () => {
    const question = 'A date usually exists because something else depends on it, so what is the 15th for?';
    const raw = rawTestContent();
    const cards = (raw.cards as { id: string; question_stems: Record<string, string[]> }[]).map((c) => structuredClone(c));
    const whyNow = cards.find((c) => c.id === 'why-now')!;
    // A stem that shares its first six words with why-now's nudge, and that the device would accept as a question.
    whyNow.question_stems.why = [...whyNow.question_stems.why, 'A date usually exists because something else depends on it: what is that here?'];
    const told = loadContent({ ...raw, cards });
    expect(shownStems(told.habit('why-now'))).toContain(whyNow.question_stems.why.at(-1));
    const pts = clone(points);
    pts[1].question = question;
    const at = (c: typeof content) => pointProblems({ point: pts[1], target: 1, situation, plan, content: c, kept: [{ target: 0, point: pts[0] }] });
    expect(at(told)).toEqual([]);
    expect(generatedProblems(assembleScenario(situation, pts, plan, ID, 'scripted'), told, plan)).toEqual([]);
    // The same question against the card as frozen, which has no such stem.
    expect(at(content)).toEqual(['points.1.question: repeats a line the mentor says later ("a date usually exists because something")']);
  });

  test('a word in another number is the same word; a word that only ends like a plural is not', () => {
    const held = (...w: string[]) => new Set(w);
    // "Andes" is not "and", nor "notes" "not", whichever side holds which.
    expect(sameWord('andes', held('and'))).toBe(false);
    expect(sameWord('and', held('andes'))).toBe(false);
    expect(sameWord('notes', held('not'))).toBe(false);
    expect(sameWord('not', held('notes'))).toBe(false);
    for (const [plural, singular] of [['rates', 'rate'], ['boxes', 'box'], ['branches', 'branch'], ['wishes', 'wish'], ['taxes', 'tax']]) {
      expect(sameWord(plural, held(singular)), plural).toBe(true);
      expect(sameWord(singular, held(plural)), singular).toBe(true);
    }
    // A bare "s" comes off only when four letters are left.
    expect(sameWord('bits', held('bit'))).toBe(false);
    expect(sameWord('bit', held('bits'))).toBe(false);
    expect(sameWord('rate', held('rate'))).toBe(true);
  });

  test('the stop list holds only ordinary contract words', () => {
    expect([...ORDINARY_CAPITALS].sort()).toEqual(['Agreement', 'Company', 'Contract', 'Counsel', 'Customer', 'Legal', 'Product', 'Supplier', 'Vendor']);
  });

  describe('a name only the ask uses, and a standard that is not one', () => {
    const askWith = (extra: string) => {
      const s = clone(situation);
      s.ask.text += extra;
      return s;
    };
    const namesIn = (s: Situation) => situationProblems(s, plan, content, ID).filter((p) => p.startsWith('ask.text: names')).map((p) => /"([^"]+)"/.exec(p)?.[1]);

    test('the line sent back names the name, says where to say what it is, and keeps its place in the feedback', () => {
      const s = askWith(' I already sent AzureLink the draft.');
      const block = feedback(situationFindings(s, plan, content, ID)) ?? '';
      const line = block.split('\n').find((l) => l.includes('AzureLink')) ?? '';
      expect(line.split('AzureLink')).toHaveLength(4); // quoted once, then twice in what to do
      expect(line).toContain('say in the brief');
      expect(line).toBe(`- the ask's text: ${strayNameSays('AzureLink')}`);
      expect(line.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
    });

    test('a name of twenty letters still comes through the cap whole; each of several names keeps its own line', () => {
      const long = `Brightwater${'x'.repeat(9)}`;
      const s = askWith(` I told ${long} and Halcyon and Stratus we would answer.`);
      const lines = (feedback(situationFindings(s, plan, content, ID)) ?? '').split('\n').slice(1);
      expect(lines).toEqual([long, 'Halcyon', 'Stratus'].map((w) => `- the ask's text: ${strayNameSays(w)}`));
    });

    const LISTED = ['FedRAMP', 'SOC', 'ISO', 'NIST', 'GDPR', 'CCPA', 'CPRA', 'HIPAA', 'PCI', 'DSS', 'SOX', 'FISMA', 'ITAR', 'EAR', 'COPPA', 'FERPA', 'GLBA', 'DORA', 'NIS2', 'CMMC', 'StateRAMP', 'HITRUST', 'CSA', 'STAR', 'WCAG', 'ADA', 'SLA', 'SLAs', 'MSA', 'SOW', 'NDA', 'DPA', 'API', 'APIs', 'SDK', 'SaaS', 'IoT', 'AI', 'ML', 'IP', 'PII', 'PHI', 'RFP', 'KPI', 'SSO', 'MFA'];

    test('a regime, standard or certification named in the ask, alone or with its number, is not a party', () => {
      const s = askWith(' Do we need FedRAMP, SOC 2, SOC2, GDPR, PCI DSS and PCI-DSS, and what about our SLAs?');
      expect(namesIn(s)).toEqual([]);
      for (const word of LISTED) {
        for (const written of [word, `${word} 2`, `${word}2`, word.toLowerCase(), word.toUpperCase()]) {
          expect(namesIn(askWith(` Does ${written} apply here?`)), written).toEqual([]);
        }
      }
      for (const word of STANDARDS_NOT_PARTIES) expect(LISTED.map((w) => w.toLowerCase()), word).toContain(word.toLowerCase());
    });

    test('a name still is one beside a standard; and a party whose name holds a listed word is a name', () => {
      expect(namesIn(askWith(' Do we need FedRAMP and SOC 2 before we answer AzureLink?'))).toEqual(['AzureLink']);
      expect(namesIn(askWith(' Does Star Freight need SOC 2?'))).toEqual(['Star', 'Freight']);
      expect(namesIn(askWith(' Does Ravenmark ISO Freightline need SOC 2?'))).toEqual(['Ravenmark', 'Freightline']);
      expect(namesIn(askWith(' Does FedRAMP Ridge need a review?'))).toEqual(['FedRAMP', 'Ridge']);
    });

    test('a standard keeps its level; a word that is not a level does not ride along', () => {
      for (const ask of [
        'Do we need FedRAMP High?', 'Do we need FedRAMP Moderate?', 'Is it FedRAMP Authorized yet?', 'Are they FedRAMP Ready?', 'Do we need SOC 2 Type II?',
        'Do we need SOC 2 Type 2?', 'Do we need CMMC Level 2?', 'Do we need Tier 3 FedRAMP?',
      ]) expect(namesIn(askWith(` ${ask}`)), ask).toEqual([]);
      expect(namesIn(askWith(' Does Star Freight need it?'))).toEqual(['Star', 'Freight']);
      expect(namesIn(askWith(' Does ISO Logistix need it?'))).toEqual(['Logistix']);
      expect(namesIn(askWith(' Does FedRAMP Ridge need it?'))).toEqual(['FedRAMP', 'Ridge']);
    });

    test('an ordinary capitalized word beside a standard does not make it part of a name', () => {
      expect(namesIn(askWith(' Can you steer on the SaaS Agreement?'))).toEqual([]);
      expect(namesIn(askWith(' Can you steer on the SaaS Monday?'))).toEqual([]);
      expect(namesIn(askWith(' Can you steer on the SaaS Ridge?'))).toEqual(['SaaS', 'Ridge']);
    });

    test('a contraction, a word that opens a quotation, a word held inside a hyphenated one, and an abbreviation are no name; an invented one still is', () => {
      for (const ask of [
        " We're stuck, and I've said so.",
        ' He wrote: "Please sign by the 15th."',
        ' The ML-based tool is the issue, and the ZQX-data-widget too.',
      ]) expect(namesIn(askWith(ask)), ask).toEqual([]);
      expect(namesIn(askWith(' He wrote: "Please ask Brightway."'))).toEqual(['Brightway']);
    });

    test('ordinary capitalized words of a deal, a role, a department and a place are not parties; a name among them is', () => {
      for (const ask of [
        'Please check the Order Form.', 'The Statement of Work is attached.', 'The Master Services Agreement is signed.', 'See Exhibit A.', 'It is a Proof of Concept.',
        'Our General Counsel is out.', 'It is governed in the United States.', 'Engineering wants it.', 'The Board wants it.', 'This is a Pilot.',
        'The office in Texas wants it.', 'Sign it in California.', 'Sell it in Europe.', 'The office in New Zealand wants it.', 'Sign it in British Columbia.', 'The Data Processing Addendum is next.', 'The Subscription Renewal Terms apply.',
        'The Lead Security Architect asked.', 'The Chief Executive Officer asked.', 'The United Kingdom office asked.', 'The European Union rules apply.',
      ]) expect(namesIn(askWith(` ${ask}`)), ask).toEqual([]);
      expect(namesIn(askWith(' Please check the Brightway Order Form.'))).toEqual(['Brightway']);
      expect(ORDINARY_CAPITALS).not.toContain('Order');
      expect(ORDINARY_IN_AN_ASK).toContain('Order');
      for (const product of ['Slack', 'Zoom', 'Excel', 'Salesforce', 'GitHub', 'Jira', 'Google', 'Azure', 'Linux']) {
        expect(new Set(namesIn(askWith(` Can we move it to ${product}?`))), product).toEqual(new Set([product]));
      }
    });

    test('the names the model really used in the recorded runs are still refused', () => {
      for (const name of ['Nexus', 'NeuralFlow', 'CloudSync', 'CloudPulse', 'AzureLink']) {
        expect(namesIn(askWith(` Can we move it to ${name} this week?`)), name).toEqual([name]);
      }
    });

    test('a name of forty letters is cut inside the line, and the advice stays in it', () => {
      const long = `Brightwater${'x'.repeat(29)}`;
      const line = (feedback(situationFindings(askWith(` I told ${long} we would answer.`), plan, content, ID)) ?? '').split('\n')[1];
      expect(line.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
      expect(line).toContain('say in the brief what');
      expect(line).toContain('out of the message');
      expect(line).not.toContain(long);
    });
  });

  describe('a speaker label at the start of the ask is taken off, not refused', () => {
    const own = colleague.name;
    const labelled = (text: string) => situationFrom({ ...reply, ask: { ...reply.ask, text } }, colleague, DEAL).situation;
    test.each([
      [`${own}, I need a path forward on this.`, 'I need a path forward on this.'],
      [`${own}: i need a path forward on this.`, 'I need a path forward on this.'],
      [`${own} here. I need a path forward on this.`, 'I need a path forward on this.'],
      [`${own} here, I need a path forward on this.`, 'I need a path forward on this.'],
      [`${own} here - I need a path forward on this.`, 'I need a path forward on this.'],
    ])('the label is removed and what is left is capitalized: %s', (text, kept) => {
      const s = labelled(text);
      expect(s.ask.text).toBe(kept);
      expect(situationProblems(s, plan, content, ID).filter((p) => p.startsWith('ask.text'))).toEqual([]);
    });

    test('another leading name is judged as before, and a narrated ask is still refused', () => {
      const other = labelled('Kwame, can you look at this?');
      expect(other.ask.text).toBe('Kwame, can you look at this?');
      const narrated = labelled(`${own} wrote: 'Can you look at this?'`);
      expect(narrated.ask.text).toBe(`${own} wrote: 'Can you look at this?'`);
      expect(situationProblems(narrated, plan, content, ID).some((p) => p.includes('is told about, not spoken'))).toBe(true);
    });

    test('the ask that is kept is the cleaned one', async () => {
      const first = { purpose: 'generate_scenario' as const, reply: { ...clone(reply), ask: { ...reply.ask, text: `${own}, ${reply.ask.text}` } } };
      const r = await generateScenario(new ScriptedProvider([first, ...good().slice(1)]), plan, content, ID);
      expect(r.ok && r.value.scenario.ask.text).toBe(reply.ask.text.charAt(0).toUpperCase() + reply.ask.text.slice(1));
    });
  });

  type WRow = { rule: string; scenario: (s: Scenario) => void; path: RegExp };
  const WHOLE_ROWS: WRow[] = [
    { rule: 'two labels alike on one point', scenario: (s) => void (s.points[0].notices[1].label = s.points[0].notices[0].label.toUpperCase()), path: /^points\.0\.notices: / },
    { rule: 'marked reviewed', scenario: (s) => void (s.reviewed = true), path: /^reviewed: / },
    { rule: 'a press', scenario: (s) => void (s.points[2].press = { notice: 1, question: 'What sum?', tell: 'Name a sum.' }), path: /^points\.2\.press: / },
    { rule: 'a point on another habit', scenario: (s) => void ([s.points[0], s.points[1]] = [s.points[1], s.points[0]]), path: /^points\.0\.habit: / },
    { rule: 'a point on another criterion of its habit', scenario: (s) => void (s.points[0].target = 'who-says-yes'), path: /^points\.0\.target: is who-says-yes; the plan's target 1 is after-the-sale/ },
    { rule: 'a point too few', scenario: (s) => void s.points.pop(), path: /^points: 2 points; the plan has 3 targets/ },
    { rule: 'an empty id', scenario: (s) => void (s.id = ''), path: /^id: / },
    { rule: 'an ask line over 600 characters', scenario: (s) => void (s.ask.text = 'word '.repeat(120)), path: /^ask: the ask line is \d+ characters/ },
  ];

  test('the ask line is checked on the whole only: at the step the schema and the code keep it short', () => {
    const s = clone(situation);
    // Ended as a sentence, so that only the line's length is in question here.
    s.ask.text = `${'word '.repeat(119)}word.`;
    expect(situationProblems(s, plan, content, ID).filter((p) => p.startsWith('ask'))).toEqual([]);
    // The longest ask the schema allows, under the longest name and role the code can choose, is under the cap.
    const longest = `${[...COLLEAGUE_NAMES].sort((a, b) => b.length - a.length)[0]} (${[...COLLEAGUE_ROLES].sort((a, b) => b.length - a.length)[0]}) asks: ${'a'.repeat(440)}`;
    expect(longest.length).toBeLessThan(600);
  });

  test.each(WHOLE_ROWS)('the whole is refused for $rule', (row) => {
    const s = assembleScenario(situation, points, plan, ID, 'scripted');
    row.scenario(s);
    const all = generatedProblems(s, content, plan);
    expect(all.some((p) => row.path.test(p)), all.join('\n')).toBe(true);
  });

  test('a bad scenario never throws; every problem is returned once', () => {
    const s = clone(situation);
    const pts = clone(points);
    s.brief += ' Hosted with Salesforce.';
    pts[2].reveal += ' That would be incorrect.';
    expect(whole(s, pts)).toHaveLength(2);
    expect(() => generatedProblems({ id: 'broken' } as never, content, plan)).not.toThrow();
    expect(generatedProblems({ id: 'broken' } as never, content, plan).length).toBeGreaterThan(0);
    expect(() => pointProblems({ point: {} as never, target: 0, situation, plan, content, kept: [] })).not.toThrow();
    expect(() => situationProblems({} as never, plan, content, ID)).not.toThrow();
  });

  test('a real name is matched as a whole word only', () => {
    expect(REAL_NAMES.length).toBeGreaterThanOrEqual(50);
    for (const word of ['Adobe', 'Azure', 'Dell', 'Uber', 'Apple', 'Oracle', 'Square', 'Stripe', 'Intel', 'Intuit', 'Anthropic']) expect(REAL_NAMES).not.toContain(word);
    const s = clone(situation);
    s.ask.text += ' Our googled notes say otherwise.';
    expect(situationProblems(s, plan, content, ID)).toEqual([]);
    s.ask.text += ' Even google agrees.';
    expect(situationProblems(s, plan, content, ID)).toEqual([expect.stringMatching(/^ask\.text: /)]);
  });
});

describe('what a small local model first wrote is refused for what is wrong with it', () => {
  test('run 1, as the model wrote it: each fault by its rule', () => {
    const run1Plan: GeneratePlan = {
      ...plan,
      kind: 'breaks_usual',
      targets: [
        { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fresh },
        { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.linked },
        { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
      ],
      industry: 'real estate tech',
      dealType: 'reseller arrangement',
      lenses: ['evidence', 'adversary', 'depth'],
    };
    const r = split(run1);
    // Its changed fact ("why") cannot even parse now.
    expect(SituationSchema.safeParse(r.situation).success).toBe(false);
    expect(situationProblems(r.situation, run1Plan, content, ID)).toEqual(RUN1_PROBLEMS.filter((p) => !p.startsWith('points.')));
    expect(whole(r.situation, r.points, run1Plan)).toEqual(RUN1_PROBLEMS);
  });

  test("run 2's reply 4, as the model wrote it: the lens lines as questions and the copied example", () => {
    const run2Plan: GeneratePlan = {
      ...plan,
      kind: 'breaks_usual',
      targets: [
        { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.fresh },
        { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.linked },
        { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.linked },
      ],
      industry: 'fintech startup',
      dealType: 'enterprise software license',
      lenses: ['audience', 'assumptions', 'adversary'],
    };
    const r = split(run2);
    const all = whole(r.situation, r.points, run2Plan);
    // Its full list, exactly: the lens lines as questions, the copied example, the fact copies, and its brief telling the
    // learner what to do. Its first key copies the when fact, which the situation marks as not mattering.
    const answer = "is about an answer the learner has not given; a mentor's question asks them to think about the situation";
    const copies = 'copies a fact; a notice states the idea the habit calls for';
    const again = 'repeats a notice written before it';
    expect(all).toEqual([
      'brief: tells the reader what to do ("You need to"); it says only who they are, what the company does and what has happened',
      // (Its first question, "Who will read your reply and what do they need first?", waits on the learner's answer: no longer refused.)
      // Its reveals say "The learner needs to…": refused since reveals are said to the learner, never about them.
      `points.0.reveal: ${SPEAKS_ABOUT_LEARNER}`,
      `points.0.notices.0.text: ${copies}`,
      `points.1.question: ${answer}`,
      `points.1.notices.0.text: ${copies}`,
      `points.1.notices.1.text: ${copies}`,
      `points.1.notices.2.text: ${again}`,
      // One observation credited on three points: the third label of each is the same. Told once, by the line that names the label.
      'points.1.notices.2.label: repeats "Saw that the discount ends at renewal", a label of point 1; one observation is credited once',
      `points.2.question: ${answer}`,
      'points.2.notices.0.text: is about the learner; a notice states the specific in this situation',
      `points.2.reveal: ${SPEAKS_ABOUT_LEARNER}`,
      `points.2.notices.1.text: ${copies}`,
      `points.2.notices.2.text: ${again}`,
      'points.2.notices.2.label: repeats "Saw that the discount ends at renewal", a label of point 1; one observation is credited once',
      'points.2.notices.2.label: repeats "Saw that the discount ends at renewal", a label of point 2; one observation is credited once',
    ]);
    // And each point is refused at its own step, as it would have been while being written.
    for (let i = 0; i < 3; i++) expect(stepProblems(r.situation, r.points, i, run2Plan).length).toBeGreaterThan(0);
  });

  test("run 3's stub labels, as the model wrote them: the first point is refused for its three short labels, and the brief for telling the learner what to do", () => {
    const run3Plan: GeneratePlan = {
      ...plan,
      kind: 'breaks_usual',
      targets: [
        { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.fresh },
        { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.linked },
        { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.linked },
      ],
      industry: 'fintech startup',
      dealType: 'enterprise software license',
      lenses: ['audience', 'assumptions', 'adversary'],
    };
    expect(WrittenPointSchema.safeParse(run3.point).success).toBe(true);
    const short = (j: number, label: string) => `points.0.notices.${j}.label: "${label}" is under 3 words; a label names what the learner noticed or did`;
    expect(pointProblems({ point: run3.point, target: 0, situation: run3.situation, plan: run3Plan, content, kept: [] }))
      .toEqual([short(0, 'Saw that'), short(1, 'Identified'), short(2, 'Noted')]);
    expect(situationProblems(run3.situation, run3Plan, content, ID))
      .toEqual(['brief: tells the reader what to do ("You need to"); it says only who they are, what the company does and what has happened']);
  });

  test("run 5's kept situation, as the model wrote it: its ask calls the other company by a name the brief and the facts never use", () => {
    // The id it was written under gives the colleague it was written for.
    const run5Colleague = colleagueFor('g-check5-real-202');
    expect(run5Colleague).toEqual({ name: 'Fatima', role: 'Finance Director' });
    expect(GivenSituationSchema.safeParse(run5).success).toBe(true);
    const s = withColleague(GivenSituationSchema.parse(run5), run5Colleague);
    expect(s.brief).toContain('NeuralPath');
    expect(situationProblems(s, plan, content, ID)).toEqual([
      `ask.text: ${strayNameSays('VertexFlow')}`,
    ]);
    expect(feedback(situationFindings(s, plan, content, ID))).toBe(
      `${FEEDBACK_HEAD}\n- the ask's text: ${strayNameSays('VertexFlow')}`,
    );
  });

  test("run 7's refused situation, as the model wrote it: a role after \"their\" is not a name, and nothing else is found", () => {
    const run7Colleague = colleagueFor('g-check7-round4-205');
    expect(run7Colleague).toEqual({ name: 'Leila', role: 'VP Partnerships' });
    expect(GivenSituationSchema.safeParse(run7).success).toBe(true);
    const s = withColleague(GivenSituationSchema.parse(run7), run7Colleague);
    expect(s.ask.text).toContain('their Lead Security Architect');
    expect(situationProblems(s, plan, content, 'g-check7-round4-205')).toEqual([]);
  });

  // The card tool makes this call with an object literal and types the result as a Situation. The guard is the type
  // check itself (`npx tsc --noEmit -p tsconfig.app.json` reads this file): without withColleague's first, non-generic
  // form, `most` widens to string and this line does not compile.
  test('a situation literal that carries its title comes back a Situation, its question word kept as a question word', () => {
    const fact = (q: string) => ({ question: q, text: 'A made-up fact.', matters: true, why: 'A made-up reason.', who_knows: 'The made-up owner' });
    const s: Situation = withColleague({
      title: 'A made-up harvest',
      sizing: { stakes: 1, complexity: 1, reversibility: 1, time: 1 },
      ask: { text: 'Sam, can we sign the harvest deal on Friday?' },
      brief: 'You are counsel at a made-up orchard business.',
      facts: { who: fact('Who?'), what: fact('What?'), when: fact('When?'), where: fact('Where?'), why: fact('Why?'), how: fact('How?') },
      most: 'what',
      advise: { audience: 'The made-up owner', good_points: ['Say what the harvest needs.', 'Say who decides.'] },
      variant: { changed_fact: 'The harvest is now twice as large as before.', still_holds: false, why: 'A made-up reason.' },
    }, { name: 'Sam', role: 'Head of Operations' });
    expect(s.title).toBe('A made-up harvest');
    expect(s.most).toBe('what');
    expect(s.ask).toEqual({ name: 'Sam', role: 'Head of Operations', text: 'Can we sign the harvest deal on Friday?' });
  });
});

/**
 * What the device now finds in run 1's reply. Its colleague's role, "Senior Associate", is not
 * checked: the code chooses the colleague, and the model no longer writes a role.
 */
const ABOUT_LEARNER = 'is about the learner; a notice states the specific in this situation';
const SPEAKS_ABOUT_LEARNER = 'speaks about the learner; this is said to the learner';
const RUN1_PROBLEMS: string[] = [
  'variant.changed_fact: "why" is not a sentence stating the new fact',
  // Its brief speaks of "your client" and names no colleague, which is accepted: only a different colleague is refused.
  `points.0.notices.0.text: ${ABOUT_LEARNER}`,
  `points.0.notices.1.text: ${ABOUT_LEARNER}`,
  `points.1.notices.0.text: ${ABOUT_LEARNER}`,
  `points.1.notices.1.text: ${ABOUT_LEARNER}`,
  'points.1.question: names its own answer ("risk", "management" in the key notice, not in the ask, the brief or the title)',
  `points.2.notices.0.text: ${ABOUT_LEARNER}`,
  `points.2.notices.1.text: ${ABOUT_LEARNER}`,
  // Its third reveal says "The learner needs to…": refused since reveals are said to the learner, never about them.
  `points.2.reveal: ${SPEAKS_ABOUT_LEARNER}`,
  // "What is driving the Friday deadline…": only the when fact says Friday; the ask and the brief speak of closing soon.
  'points.2.question: tells the learner part of the when fact ("friday"); the learner has to ask for it',
];

describe('the reply shapes', () => {
  test('a situation missing a question word, or naming two facts as most, cannot parse', () => {
    expect(SituationSchema.safeParse(reply).success).toBe(true);
    const noHow = clone(reply) as { facts: Partial<SituationReply['facts']> };
    delete noHow.facts.how;
    expect(SituationSchema.safeParse(noHow).success).toBe(false);
    expect(SituationSchema.safeParse({ ...reply, facts: { ...reply.facts, whether: reply.facts.how } }).success).toBe(false);
    expect(SituationSchema.safeParse({ ...reply, most: ['what', 'how'] }).success).toBe(false);
    expect(SituationSchema.safeParse({ ...reply, most: 'what and how' }).success).toBe(false);
  });

  test('the shapes cap every field a session prompt carries', () => {
    const long = (n: number) => 'a'.repeat(n + 1);
    const sit = (edit: (s: SituationReply) => void) => {
      const s = clone(reply);
      edit(s);
      return SituationSchema.safeParse(s).success;
    };
    const pt = (edit: (p: WrittenPoint) => void) => {
      const p = clone(points[0]);
      edit(p);
      return WrittenPointSchema.safeParse(p).success;
    };
    // The counterparty reaches a prompt only when a refused situation is shown back (shownSituation); the title is the
    // device's. One longer than a brief may be cannot parse.
    expect(sit((s) => void (s.counterparty = long(900)))).toBe(false);
    expect(sit((s) => void (s.counterparty = ''))).toBe(true);
    expect(sit((s) => void (s.ask.text = long(440)))).toBe(false);
    expect(sit((s) => void (s.ask.text = 'a'.repeat(440)))).toBe(true);
    expect(sit((s) => void (s.brief = long(900)))).toBe(false);
    expect(sit((s) => void (s.facts.who.text = long(300)))).toBe(false);
    expect(sit((s) => void (s.variant.why = long(600)))).toBe(false);
    expect(sit((s) => void (s.variant.changed_fact = 'a'.repeat(19)))).toBe(false);
    expect(sit((s) => void (s.advise.good_points = ['one']))).toBe(false);
    expect(sit((s) => void (s.advise.good_points = ['a', 'b', 'c', 'd', 'e']))).toBe(false);
    expect(sit((s) => void (s.sizing.stakes = 4))).toBe(false);
    expect(pt((p) => void (p.question = long(300)))).toBe(false);
    expect(pt((p) => void (p.key.label = long(80)))).toBe(false);
    expect(pt((p) => void (p.key.text = long(300)))).toBe(false);
    expect(pt((p) => void (p.reveal = long(900)))).toBe(false);
    expect(pt((p) => void delete (p as Partial<WrittenPoint>).second)).toBe(false);
    expect(pt((p) => void delete p.third)).toBe(true);
  });

  test('both shapes convert to JSON Schema', () => {
    const json = z.toJSONSchema(SituationSchema) as unknown as { properties: { facts: { required: string[] } }; required: string[] };
    expect(json.properties.facts.required).toEqual(['who', 'what', 'when', 'where', 'why', 'how']);
    expect(json.required).not.toContain('points');
    // The model is asked for the counterparty as a string it must give, though the device takes a missing one as empty.
    expect(json.required).toContain('counterparty');
    expect((json as unknown as { properties: Record<string, { type?: string; maxLength?: number }> }).properties.counterparty).toMatchObject({ type: 'string', maxLength: 900 });
    const point = z.toJSONSchema(WrittenPointSchema) as unknown as { required: string[] };
    expect(point.required).toEqual(['question', 'key', 'second', 'reveal']);
  });
});

/** The scripted replies for a good run: the situation, then each point. */
const good = (): ScriptEntry[] => [
  { purpose: 'generate_scenario', reply },
  ...points.map((reply) => ({ purpose: 'generate_point' as const, reply })),
];
/** A point the device refuses for a notice: its question is clean, so no stem stands in for it. */
const badPoint = (i: number): WrittenPoint => ({ ...clone(points[i]), second: { ...points[i].second, text: 'The learner names who carries it.' } });
/** The situation reply with its brief naming another colleague in place of the fixture's. */
const briefFor = (c: { name: string; role: string }): SituationReply => ({ ...clone(reply), brief: reply.brief.replace(`${colleague.name}, ${colleague.role}`, `${c.name}, ${c.role}`) });
/** Both a situation and a reply (the title and the counterparty): a reply's shape drops the title, a situation's ignores the counterparty. */
const badSituation = (): Situation & Omit<SituationReply, 'company'> => ({ ...clone(situation), counterparty: reply.counterparty, brief: `${situation.brief} The deal is like one we did with Microsoft.` });

describe('the calls', () => {
  test('the situation is asked for once and each point once, in order, and progress is reported before each call', async () => {
    const p = new ScriptedProvider(good());
    const seen: string[] = [];
    const progress: GenerateProgress[] = [];
    const watching: Provider = { ...p, id: p.id, model: p.model, listModels: () => p.listModels(), text: (r) => p.text(r), structured: (r) => {
      seen.push(`call ${r.purpose}`);
      return p.structured(r);
    } };
    const r = await generateScenario(watching, plan, content, ID, { onProgress: (at) => {
      progress.push(at);
      seen.push(at.step === 'situation' ? 'progress situation' : `progress point ${at.n}`);
    } });
    expect(r.ok).toBe(true);
    expect(p.calls.map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_point', 'generate_point', 'generate_point']);
    expect(progress).toEqual([{ step: 'situation' }, { step: 'point', n: 1, of: 3 }, { step: 'point', n: 2, of: 3 }, { step: 'point', n: 3, of: 3 }]);
    expect(seen).toEqual(['progress situation', 'call generate_scenario', 'progress point 1', 'call generate_point', 'progress point 2', 'call generate_point', 'progress point 3', 'call generate_point']);
    // With what each point and the good points rely on, read from the texts kept (Task 20).
    expect(r.ok && r.value.scenario).toEqual(withRelied({ ...assembleScenario(situation, points, plan, ID, 'scripted'), points_planned: 3 }));
    expect(p.calls[0]).toMatchObject(situationPrompt(plan, content, ID));
    expect(p.calls[1]).toMatchObject(pointPrompt({ plan, content, situation, index: 0, earlier: [] }));
  });

  test('each point is told the questions written before it', async () => {
    const p = new ScriptedProvider(good());
    await generateScenario(p, plan, content, ID);
    const [, first, second, third] = p.calls;
    for (const q of points.map((x) => x.question)) expect(first.user).not.toContain(q);
    expect(first.user).not.toContain(POINT_KEYS.earlier);
    expect(second.user).toContain(points[0].question);
    expect(second.user).not.toContain(points[1].question);
    expect(third.user).toContain(points[0].question);
    expect(third.user).toContain(points[1].question);
    expect(third.user).toContain(POINT_KEYS.earlier);
  });

  test('a bad situation is asked for again twice at most, then the scenario is refused with no point asked for', async () => {
    const p = new ScriptedProvider([...[badSituation(), badSituation(), badSituation(), reply].map((reply): ScriptEntry => ({ purpose: 'generate_scenario', reply })), ...good().slice(1)]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(p.calls.map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_scenario', 'generate_scenario']);
  });

  test('a bad situation then a good one goes on to the points', async () => {
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: badSituation() }, ...good()]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    expect(p.calls.map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_scenario', 'generate_point', 'generate_point', 'generate_point']);
  });

  test('a point that cannot be written is dropped and the scenario is kept with the others; the situation and the earlier points are not asked for again', async () => {
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: points[0] },
      { purpose: 'generate_point', reply: badPoint(1) },
      { purpose: 'generate_point', reply: badPoint(1) },
      { purpose: 'generate_point', reply: badPoint(1) },
      { purpose: 'generate_point', reply: points[2] },
    ]);
    const r = await generateScenario(p, plan, content, ID);
    expect(p.calls.map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_point', 'generate_point', 'generate_point', 'generate_point', 'generate_point']);
    // The re-asks for point 2 carry its prompt, the reply refused and what was wrong; the next point is the third, told only the kept question.
    expect(p.calls[3].user.startsWith(`${p.calls[2].user}\n\nRECENT CONVERSATION\n${SHOWN_LEAD}\n${shownPoint(badPoint(1))}\n${REASK_HEAD}\n- `)).toBe(true);
    for (const head of [FEEDBACK_HEAD, SHOWN_LEAD, REASK_HEAD]) expect(p.calls[5].user).not.toContain(head);
    expect(p.calls[5].user).toContain(points[0].question);
    expect(p.calls[5].user).not.toContain('your answer take for granted');
    expect(p.calls[5].system).toContain(content.habit('offer-a-yes-if').name);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const kept = { ...plan, targets: [plan.targets[0], plan.targets[2]] };
    expect(r.value.scenario).toEqual(withRelied({ ...assembleScenario(situation, [points[0], points[2]], kept, ID, 'scripted'), points_planned: 3 }));
    expect(r.value.targets).toEqual(kept.targets);
    // The dropped point carries the problems of its last reply.
    expect(r.value.dropped).toEqual([{ target: plan.targets[1], problems: stepProblems(situation, [points[0], badPoint(1)], 1) }]);
    expect(r.value.dropped[0].problems).toEqual([expect.stringMatching(/^points\.1\.notices\.1\.text: is about the learner/)]);
  });

  test('a point that does not parse three times is dropped the same way', async () => {
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: { nonsense: true } },
      { purpose: 'generate_point', reply: { fail: 'unusable' } },
      { purpose: 'generate_point', reply: { nonsense: true } },
      { purpose: 'generate_point', reply: points[1] },
      { purpose: 'generate_point', reply: points[2] },
    ]);
    // The anchor is another target: a scenario is never kept without the anchor's own point.
    const r = await generateScenario(p, { ...plan, anchor: plan.targets[1].habit }, content, ID);
    expect(r.ok && r.value.dropped).toEqual([{ target: plan.targets[0], problems: ['reply did not match the expected shape'] }]);
    expect(r.ok && r.value.targets).toEqual(plan.targets.slice(1));
  });

  test('with fewer than two points written the scenario is refused', async () => {
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: points[0] },
      ...Array.from({ length: 6 }, (_, i) => ({ purpose: 'generate_point' as const, reply: badPoint(i < 3 ? 1 : 2) })),
    ]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(p.calls).toHaveLength(8);
  });

  test('a plan of one target whose point cannot be written is refused', async () => {
    const one: GeneratePlan = { ...plan, targets: [plan.targets[0]], lenses: ['stakes'] };
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: badPoint(0) })),
    ]);
    const r = await generateScenario(p, one, content, ID);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    // And with its point written, one point is enough.
    const q = new ScriptedProvider([{ purpose: 'generate_scenario', reply }, { purpose: 'generate_point', reply: points[0] }]);
    const kept = await generateScenario(q, one, content, ID);
    expect(kept.ok && kept.value.scenario.points).toHaveLength(1);
  });

  test("the anchor's own point is required: once it is dropped no further point is asked for, and the scenario is refused naming the anchor and its last problems", async () => {
    // Every place the anchor may take in the plan: first, middle, last.
    for (const at of [0, 1, 2]) {
      const anchored: GeneratePlan = { ...plan, anchor: plan.targets[at].habit };
      const p = new ScriptedProvider([
        { purpose: 'generate_scenario', reply },
        ...points.slice(0, at).map((reply): ScriptEntry => ({ purpose: 'generate_point', reply })),
        ...Array.from({ length: 3 }, (): ScriptEntry => ({ purpose: 'generate_point', reply: badPoint(at) })),
        ...points.slice(at + 1).map((reply): ScriptEntry => ({ purpose: 'generate_point', reply })),
      ]);
      const r = await generateScenario(p, anchored, content, ID);
      expect(r, `anchor at ${at}`).toMatchObject({ ok: false, reason: 'unusable' });
      if (r.ok) continue;
      expect(r.message).toContain(`"${plan.targets[at].habit}"`);
      // Its last problems, as the dropped point would have carried them.
      const last = stepProblems(situation, [...points.slice(0, at), badPoint(at)], at);
      expect(last.length).toBeGreaterThan(0);
      for (const problem of last) expect(r.message).toContain(problem);
      // The situation, the points before it, and the anchor's three asks: nothing after.
      expect(p.calls.map((c) => c.purpose), `anchor at ${at}`).toEqual(['generate_scenario', ...Array(at + 3).fill('generate_point')]);
    }
  });

  test("with the anchor's habit on two targets, the first dropped and the second kept, writing goes on and the scenario is kept", async () => {
    const twice: GeneratePlan = { ...plan, targets: [plan.targets[0], plan.targets[1], { ...plan.targets[0] }] };
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      ...Array.from({ length: 3 }, (): ScriptEntry => ({ purpose: 'generate_point', reply: badPoint(0) })),
      { purpose: 'generate_point', reply: points[1] },
      { purpose: 'generate_point', reply: points[0] },
    ]);
    const r = await generateScenario(p, twice, content, ID);
    expect(r.ok ? [] : r.message).toEqual([]);
    expect(p.calls).toHaveLength(6);
    expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([twice.targets[0]]);
    expect(r.ok && r.value.scenario.points.map((x) => x.habit)).toEqual([plan.targets[1].habit, plan.targets[0].habit]);
  });

  test("a point that is not the anchor's may still be dropped, for every place the anchor takes", async () => {
    for (const at of [0, 2]) {
      const anchored: GeneratePlan = { ...plan, anchor: plan.targets[at].habit };
      const p = new ScriptedProvider([
        { purpose: 'generate_scenario', reply },
        { purpose: 'generate_point', reply: points[0] },
        ...Array.from({ length: 3 }, (): ScriptEntry => ({ purpose: 'generate_point', reply: badPoint(1) })),
        { purpose: 'generate_point', reply: points[2] },
      ]);
      const r = await generateScenario(p, anchored, content, ID);
      expect(r.ok && r.value.dropped.map((d) => d.target), `anchor at ${at}`).toEqual([plan.targets[1]]);
    }
  });

  test('a failure on a point (refused, timeout, network) fails the scenario with that reason', async () => {
    for (const reason of ['refused', 'timeout', 'network', 'auth', 'rate_limit', 'provider'] as const) {
      const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: { fail: reason } }, ...good().slice(3)]);
      const r = await generateScenario(p, plan, content, ID);
      expect(r).toMatchObject({ ok: false, reason });
      // No further point is asked for.
      expect(p.calls.map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_point', 'generate_point']);
    }
  });

  test('a network failure on a point fails the scenario and is not counted as a dropped point', async () => {
    const p = new ScriptedProvider([...good().slice(0, 3), { purpose: 'generate_point', reply: { fail: 'network' } }]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r).toMatchObject({ ok: false, reason: 'network' });
    expect(p.calls).toHaveLength(4);
  });

  test('a point cut off twice fails the scenario as truncated', async () => {
    const p = new ScriptedProvider([...good().slice(0, 1), { purpose: 'generate_point', reply: { fail: 'truncated' } }, { purpose: 'generate_point', reply: { fail: 'truncated' } }, ...good().slice(1)]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r).toMatchObject({ ok: false, reason: 'truncated' });
  });

  test('the returned targets and dropped lists match the scenario\'s points', async () => {
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: points[0] },
      { purpose: 'generate_point', reply: points[1] },
      ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: badPoint(2) })),
    ]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.scenario.points.map((x) => [x.habit, x.target])).toEqual(r.value.targets.map((t) => [t.habit, t.criterion]));
    expect([...r.value.targets, ...r.value.dropped.map((d) => d.target)].map((t) => t.habit).sort()).toEqual(plan.targets.map((t) => t.habit).sort());
    expect(r.value.dropped.map((d) => d.target)).toEqual([plan.targets[2]]);
    // With nothing dropped, every target has its point.
    const all = await generateScenario(new ScriptedProvider(good()), plan, content, ID);
    expect(all.ok && all.value.targets).toEqual(plan.targets);
    expect(all.ok && all.value.dropped).toEqual([]);
  });

  test('a kept scenario records how many points its plan had', async () => {
    const r = await generateScenario(new ScriptedProvider(good()), plan, content, ID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.scenario.points_planned).toBe(plan.targets.length);
    expect(r.value.scenario.points).toHaveLength(plan.targets.length);
  });

  test("a written scenario records its plan's industry and deal type", async () => {
    for (const [industry, dealType] of [[plan.industry, plan.dealType], ['gaming company', 'joint venture']]) {
      const drafts: unknown[] = [];
      const r = await generateScenario(new ScriptedProvider(good()), { ...plan, industry, dealType }, content, ID, { onSituation: (d) => void drafts.push(d) });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect([r.value.scenario.industry, r.value.scenario.deal_type]).toEqual([industry, dealType]);
      expect(ScenarioSchema.parse(r.value.scenario)).toMatchObject({ industry, deal_type: dealType });
      // The draft handed over before the points says the same.
      expect(drafts).toEqual([expect.objectContaining({ industry, deal_type: dealType })]);
    }
  });

  test('a scenario that lost a point shows the difference', async () => {
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: points[0] },
      { purpose: 'generate_point', reply: badPoint(1) },
      { purpose: 'generate_point', reply: badPoint(1) },
      { purpose: 'generate_point', reply: badPoint(1) },
      { purpose: 'generate_point', reply: points[2] },
    ]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { scenario, dropped } = r.value;
    expect(scenario.points).toHaveLength(2);
    expect(scenario.points_planned).toBe(3);
    expect(scenario.points_planned! - scenario.points.length).toBe(dropped.length);
    expect(ScenarioSchema.safeParse(scenario).success).toBe(true);
  });

  test('other failures of the situation pass through unchanged', async () => {
    for (const reason of ['refused', 'auth', 'network', 'timeout', 'truncated'] as const) {
      const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: reason } }, { purpose: 'generate_scenario', reply: { fail: reason } }]);
      const r = await generateScenario(p, plan, content, ID);
      expect(r).toMatchObject({ ok: false, reason });
      expect(p.calls.every((c) => c.purpose === 'generate_scenario')).toBe(true);
    }
  });

  test('cancelling between calls returns cancelled and makes no further call', async () => {
    const p = new ScriptedProvider(good());
    const ctl = new AbortController();
    const r = await generateScenario(p, plan, content, ID, { signal: ctl.signal, onProgress: (at) => {
      if (at.step === 'point' && at.n === 2) ctl.abort();
    } });
    expect(r).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(p.calls.map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_point']);
  });

  test('cancelling during a call returns cancelled and no scenario', async () => {
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply }, { purpose: 'generate_point', reply: { hang: true } }, ...good().slice(1)]);
    const ctl = new AbortController();
    const pending = generateScenario(p, plan, content, ID, { signal: ctl.signal, onProgress: (at) => {
      if (at.step === 'point') setTimeout(() => ctl.abort(), 0);
    } });
    const r = await pending;
    expect(r).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(p.calls).toHaveLength(2);
  });

  test('the whole is checked once more at the end: what the steps cannot see still refuses the scenario', async () => {
    // The empty id's colleague, named in the brief, so that every step passes.
    const r = await generateScenario(new ScriptedProvider([{ purpose: 'generate_scenario', reply: briefFor(colleagueFor('')) }, ...good().slice(1)]), plan, content, '');
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(!r.ok && r.message).toMatch(/id: /);
  });

  test('generateScenario passes timeoutMs to every call', async () => {
    const seen: StructuredRequest<unknown>[] = [];
    let n = 0;
    const spy: Provider = {
      id: 'scripted', model: 'spy',
      listModels: async () => ({ ok: true, value: [] }),
      text: async () => ({ ok: false, reason: 'provider', message: 'not used' }),
      structured: async <T,>(req: StructuredRequest<T>) => {
        seen.push(req as StructuredRequest<unknown>);
        const parsed = req.schema.safeParse(req.purpose === 'generate_scenario' ? reply : points[n++]);
        return parsed.success ? { ok: true as const, value: parsed.data } : { ok: false as const, reason: 'unusable' as const, message: 'x' };
      },
    };
    const r = await generateScenario(spy, plan, content, ID);
    expect(r.ok).toBe(true);
    expect(GENERATE_TIMEOUT_MS).toBe(300_000);
    expect(seen).toHaveLength(4);
    for (const req of seen) expect(req.timeoutMs).toBe(GENERATE_TIMEOUT_MS);
    expect(seen[0]).toMatchObject({ purpose: 'generate_scenario', maxTokens: SITUATION_MAX_TOKENS });
    for (const req of seen.slice(1)) expect(req).toMatchObject({ purpose: 'generate_point', maxTokens: POINT_MAX_TOKENS });
    expect([SITUATION_MAX_TOKENS, POINT_MAX_TOKENS]).toEqual([1400, 600]);
  });

  test('a plan naming a card the content lacks is unusable, with no call and no throw', async () => {
    const p = new ScriptedProvider(good());
    const lacking: GeneratePlan = { ...plan, targets: [...plan.targets.slice(0, 2), { habit: 'no-such-card', criterion: 'c1', reason: REASON.fits }] };
    const r = await generateScenario(p, lacking, content, ID);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(!r.ok && r.message).toMatch(/no-such-card/);
    expect(p.calls).toHaveLength(0);
  });

  test('a plan whose anchor is not one of its targets is unusable, with no call and no throw', async () => {
    for (const anchor of ['liability-caps', 'no-such-card', '']) {
      const p = new ScriptedProvider(good());
      const r = await generateScenario(p, { ...plan, anchor }, content, ID);
      expect(r, anchor).toMatchObject({ ok: false, reason: 'unusable' });
      expect(!r.ok && r.message, anchor).toMatch(/anchor/);
      expect(p.calls, anchor).toHaveLength(0);
    }
    // Each target may be the anchor.
    for (const t of plan.targets) expect((await generateScenario(new ScriptedProvider(good()), { ...plan, anchor: t.habit }, content, ID)).ok, t.habit).toBe(true);
  });

  test('a contrast pair with nothing to contrast with is written as a case that breaks the usual', async () => {
    const orphan: GeneratePlan = { ...plan, kind: 'contrast_pair', contrastWith: 'not-held' };
    const prompt = situationPrompt(orphan, content, ID);
    expect(prompt.user).toContain(KINDS.breaks_usual);
    expect(prompt.user).not.toContain(KINDS.contrast_pair);
    expect(prompt.user).not.toContain('Earlier scenario');
    const p = new ScriptedProvider(good());
    const r = await generateScenario(p, orphan, content, ID);
    expect(r.ok && r.value.scenario.kind).toBe('breaks_usual');
    // No earlier scenario held: no earlier model is recorded (label A).
    expect(r.ok && 'earlier_model' in r.value.scenario).toBe(false);
    expect(p.calls[0].user).toBe(prompt.user);
    const paired: GeneratePlan = { ...plan, kind: 'contrast_pair', contrastWith: 'friday-signature' };
    const withEarlier = situationPrompt(paired, content, ID);
    expect(withEarlier.user).toContain(KINDS.contrast_pair);
    expect(withEarlier.user).toContain(content.scenario('friday-signature').title);
    const kept = await generateScenario(new ScriptedProvider(good()), paired, content, ID);
    expect(kept.ok && kept.value.scenario.kind).toBe('contrast_pair');
    // A reviewed earlier scenario records no model: none is recorded (label A).
    expect(kept.ok && 'earlier_model' in kept.value.scenario).toBe(false);
    // Written from a model's earlier scenario, with no cast kept: the pair records that model, and its title has no second look's ending.
    const byModel: Scenario = { ...content.scenario('friday-signature'), id: 'g-earlier-m', source: 'generated', reviewed: false, generator_model: 'earlier-model' };
    const pair = await generateScenario(new ScriptedProvider(good()), { ...paired, contrastWith: byModel.id }, content.withScenarios([byModel]), ID);
    if (!pair.ok) throw new Error(pair.message);
    expect(pair.value.scenario).toMatchObject({ kind: 'contrast_pair', generator_model: 'scripted', earlier_model: 'earlier-model' });
    expect(pair.value.scenario.title).not.toMatch(/a second look/);
    // An earlier scenario that was itself a look-alike is quoted to the writer without the second look's ending, on either form.
    for (const ending of ['Friday signature', "Quillon's question"]) {
      const lookAlike: Scenario = { ...byModel, id: 'g-second', title: `OEM agreement: ${ending}, a second look` };
      const block = situationPrompt({ ...paired, contrastWith: lookAlike.id }, content.withScenarios([lookAlike]), ID).user.split('Earlier scenario')[1];
      expect(block, ending).toContain(`OEM agreement: ${ending}\n`);
      expect(block, ending).not.toMatch(/second look/);
    }
  });
});

describe('what was wrong is said on the next ask', () => {
  test('a refused point is asked for again with its problems, and its first ask carries none', async () => {
    const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: badPoint(1) }, ...good().slice(2)]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    const [, , first, second] = p.calls;
    expect(first.user).not.toContain(FEEDBACK_HEAD);
    const problems = stepProblems(situation, [points[0], badPoint(1)], 1);
    expect(problems).toEqual([expect.stringMatching(/^points\.1\.notices\.1\.text: /)]);
    const lines = feedback(stepFindings(situation, [points[0], badPoint(1)], 1))!.split('\n').slice(1);
    expect(second.user).toBe([first.user, '', 'RECENT CONVERSATION', SHOWN_LEAD, shownPoint(badPoint(1)), REASK_HEAD, ...lines].join('\n'));
    expect(second.user).toContain(`${REASK_HEAD}\n- the second notice's text: is about the learner`);
    // The path is left out; the rest of the prompt is unchanged.
    expect(second.user).not.toContain('points.1.question');
    expect(second.system).toBe(first.system);
  });

  test('a refused situation is asked for again with its problems, and its first ask carries none', async () => {
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: badSituation() }, ...good()]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    const [first, second] = p.calls;
    expect(first.user).not.toContain(FEEDBACK_HEAD);
    const shown = shownSituation(SituationSchema.parse(badSituation()));
    expect(second.user).toBe(`${first.user}\n\nRECENT CONVERSATION\n${SHOWN_LEAD}\n${shown}\n${REASK_HEAD}\n- the brief: names a real company; make up every company's name`);
    // The model sees its own reply once, as it wrote it; the line about it quotes nothing, and the name stays with the developer.
    expect(second.user.split(/microsoft/i)).toHaveLength(2);
    expect(second.user.slice(second.user.indexOf(REASK_HEAD))).not.toMatch(/microsoft/i);
    expect(situationProblems(badSituation(), plan, content, ID)).toEqual(['brief: names a real company ("Microsoft"); every company must be invented']);
    expect(second.system).toBe(first.system);
  });

  test('a situation with a letter from another script is asked for again once, told why, as "another script"', async () => {
    const glued = { ...clone(reply), brief: reply.brief.replace(/\.$/, ', and the data flows are deeply데 linked.') };
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: glued }, ...good()]);
    const why: string[] = [];
    (p as Provider).onReask = (w) => void why.push(w);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    expect(p.calls.filter((c) => c.purpose === 'generate_scenario')).toHaveLength(2);
    expect(why).toEqual(['another script']);
    expect(p.calls[1].user).toContain(`${REASK_HEAD}\n- the brief: ${OTHER_SCRIPT_PROBLEM}`);
  });

  test('a point with a letter from another script is asked for again once, told why, as "another script"', async () => {
    const glued = { ...clone(points[1]), reveal: `${points[1].reveal} The terms are межdependent.` };
    const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: glued }, ...good().slice(2)]);
    const why: string[] = [];
    (p as Provider).onReask = (w) => void why.push(w);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    expect(p.calls.filter((c) => c.purpose === 'generate_point')).toHaveLength(points.length + 1);
    expect(why).toEqual(['another script']);
    expect(p.calls[3].user).toContain(OTHER_SCRIPT_PROBLEM);
  });

  test('the feedback never exceeds its slot: five problems at most, each cut, each led by its field', () => {
    const many: Finding[] = Array.from({ length: 20 }, (_, i) => ({ path: `points.${i}.question`, problem: `points.${i}.question: x`, says: `${i} ${'word '.repeat(300)}` }));
    const block = feedback(many)!;
    const lines = block.split('\n');
    expect(lines[0]).toBe(FEEDBACK_HEAD);
    expect(lines).toHaveLength(6);
    for (const line of lines.slice(1)) {
      expect(line).toMatch(/^- the question: \d+ word/);
      expect(line.length).toBeLessThanOrEqual(2 + 200);
    }
    expect(block.length).toBeLessThanOrEqual(SLOTS.conversation * CHARS_PER_TOKEN);
  });

  test('each field is named in plain words in place of its path, by the field the reply wrote', () => {
    const names: [string, string][] = [
      ['title', 'the title'], ['ask.text', "the ask's text"], ['ask', "the ask's text"], ['brief', 'the brief'],
      ['variant.changed_fact', "the variant's changed_fact"], ['variant.why', "the variant's why"],
      ['facts.0.text', "the who fact's text"], ['facts.1.text', "the what fact's text"], ['facts.2.text', "the when fact's text"],
      ['facts.3.text', "the where fact's text"], ['facts.4.text', "the why fact's text"], ['facts.5.text', "the how fact's text"],
      ['facts.3.why', "the where fact's why"], ['facts.5.who_knows', "the how fact's who_knows"],
      // A suggestion's text is the fact's question as the reply wrote it.
      ['suggestions.2.text', "the when fact's question"],
      ['advise.audience', "the advise's audience"], ['advise.good_points.1', "the advise's good_points, item 2"],
      ['points.2.question', 'the question'], ['points.0.reveal', 'the reveal'], ['points.1', 'the point'],
      ['points.0.notices.0.label', "the first notice's label"], ['points.0.notices.0.text', "the first notice's text"],
      ['points.3.notices.1.label', "the second notice's label"], ['points.3.notices.2.text', "the third notice's text"],
    ];
    for (const [path, name] of names) {
      expect(fieldName(path), path).toBe(name);
      expect(feedback([{ path, problem: `${path}: x`, says: 'is not right here' }])).toBe(`${FEEDBACK_HEAD}\n- ${name}: is not right here`);
    }
  });

  test('no feedback line quotes the reply: every rule the steps run says what is wrong in plain words', () => {
    const lines: string[] = [];
    for (const row of SITUATION_ROWS) {
      const s = clone(situation);
      row.edit(s);
      const block = feedback(situationFindings(s, row.plan ?? plan, content, ID));
      if (block) lines.push(...block.split('\n').slice(1));
    }
    for (const row of POINT_ROWS) {
      const s = clone(situation);
      const pts = clone(points);
      row.edit(pts, s);
      const block = feedback(stepFindings(s, pts, row.index));
      if (block) lines.push(...block.split('\n').slice(1));
    }
    expect(lines.length).toBeGreaterThan(30);
    // A name only the ask uses is the one thing handed back, and on purpose: the model cannot fix "which name" unseen.
    const named = lines.filter((l) => l.startsWith("- the ask's text: names \""));
    expect(named.length).toBeGreaterThan(0);
    for (const line of named) expect(line).toMatch(/^- the ask's text: names "([^"]+)", which the brief and the facts never mention; say in the brief what \1 is, or leave \1 out of the message$/);
    // The other: a repeated label names the earlier point's label it repeats. Without a list in the prompt the model cannot know
    // which it repeated; that label is an earlier point's, already kept, never the reply's own text.
    const earlierLabels = new Set(points.flatMap((x) => [x.key.label, x.second.label, x.third!.label]));
    const repeated = lines.filter((l) => / notice: says what "/.test(l));
    expect(repeated.length).toBeGreaterThan(0);
    for (const line of repeated) {
      const m = line.match(/^- the (?:first|second|third) notice: says what "([^"]+)" already credits on an earlier question; write a different specific here, label and text$/);
      expect(m, line).not.toBeNull();
      expect(earlierLabels.has(m![1]), line).toBe(true);
    }
    // The third: a question that gives a fact away names the words that do it, taken from the question and told to be left out
    // (generate-leave-out.test.ts holds that the words are the question's own and bounded).
    const leaveOut = lines.filter((l) => /; leave those words out$|; leave that sentence out$/.test(l));
    expect(leaveOut.length).toBeGreaterThan(0);
    for (const line of leaveOut) expect(line).toMatch(/^- the question: [^"]*\("[^"]+"(?:, "[^"]+")*\)[^"]*; leave (?:those words|that sentence) out$/);
    lines.splice(0, lines.length, ...lines.filter((l) => !named.includes(l) && !repeated.includes(l) && !leaveOut.includes(l)));
    for (const line of lines) {
      expect(line, line).toMatch(/^- the [^:]*: /);
      expect(line, line).not.toMatch(/["“”]/);
      expect(line, line).not.toMatch(/points\.|facts\.|notices\./);
    }
    // The words the rows put in the reply are not handed back. A weekday or month is named only from the code's own
    // list (the "relies on" and "names its own answer" rows), never as the reply spelled it.
    const all = lines.join('\n');
    for (const said of ['Microsoft', 'AWS', 'Salesforce', 'Finance', 'Brightway', 'Ratio', 'Mentor', 'Saw that', 'You need to', 'YOUR TASK', 'a spoilage claim would go', 'a date usually exists', 'the draft names delaware']) {
      expect(all).not.toContain(said);
    }
  });

  test('"relies on" and "names its own answer" say which kind of word: a date by its name from the code\'s list, anything else by its kind, never quoted', () => {
    const relies = (edit: (p: WrittenPoint[], s: Situation) => void, i: number) => {
      const s = clone(situation);
      const pts = clone(points);
      edit(pts, s);
      return feedback(stepFindings(s, pts, i));
    };
    // A weekday the situation does not hold: named, as the code's list has it.
    expect(relies((p) => void (p[1].second.text = 'The 15th serves a trade show that Thursday.'), 1)).toBe(
      `${FEEDBACK_HEAD}\n- the second notice's text: relies on a date the situation does not mention: Thursday`,
    );
    // A team the situation does not hold: its kind only.
    const team = relies((p, s) => {
      s.facts.who.text = "A spoilage claim would go to Larkspur's two-person claims desk. Neither team has seen Tidewell's request.";
      s.facts.how.who_knows = 'Ingrid';
      s.facts.who.who_knows = 'The claims lead';
      p[0].reveal += ' The bill would go to Finance.';
    }, 0);
    expect(team).toBe(`${FEEDBACK_HEAD}\n- the reveal: relies on a person, team, company or product the situation does not mention`);
    // Names its own answer: a month by its name, anything else by its kind.
    const month = relies((p) => {
      p[1].question = 'Ingrid wants this signed by the 15th. Why then, and not nearer September?';
      p[1].key.text = "The 15th serves a plan of Ingrid's, while the date that matters to the partner falls in September.";
    }, 1);
    expect(month).toBe([
      FEEDBACK_HEAD,
      '- the question: names a date that the first notice names (September), which the ask, the brief and the title do not give; the learner has to find it',
      // The month is the when fact's, which the ask and the brief do not hold.
      '- the question: tells the learner part of the when fact ("September"); the learner has to ask for it; leave those words out',
    ].join('\n'));
    const name = relies((p) => {
      p[0].question = 'If a load spoils next spring, how would Finance cope with the claim?';
      p[0].key.text = 'Finance would pay a spoilage claim after signing, so it needs a say before anyone agrees.';
    }, 0);
    expect(name).toBe(`${FEEDBACK_HEAD}\n- the question: names a person, team, company or product that the first notice names, which the ask, the brief and the title do not give; the learner has to find it`);
  });

  test('a brief or ask that instructs is told the code\'s own list of instructing phrases', () => {
    const s = clone(situation);
    s.brief += ' You need to decide whether to agree.';
    expect(feedback(situationFindings(s, plan, content, ID))).toBe(
      `${FEEDBACK_HEAD}\n- the brief: tells the reader what to do; it never says you need to, you must, you should, your task or your job, and says only who they are, what the company does and what has happened`,
    );
    // The list is the device's own: every phrase in it is refused, in a brief and in an ask.
    for (const phrase of INSTRUCTING_PHRASES) {
      const t = clone(situation);
      t.ask.text += ` Here ${phrase} is simple.`;
      expect(situationProblems(t, plan, content, ID).some((x) => x.startsWith('ask.text: tells the reader what to do')), phrase).toBe(true);
    }
    expect([...INSTRUCTING_PHRASES]).toEqual(['you need to', 'you must', 'you should', 'your task', 'your job']);
  });

  test("a brief that names a different colleague is told the code's colleague", () => {
    const s = clone(situation);
    s.brief = s.brief.replace('Ingrid, VP Partnerships, wants', 'Ravi wants');
    expect(feedback(situationFindings(s, plan, content, ID))).toBe(
      `${FEEDBACK_HEAD}\n- the brief: uses a name or a role that the app keeps for colleagues; give that person another name or role, and keep Ingrid, the VP Partnerships, as the one who asks`,
    );
    // Whatever colleague the code chooses, the line is not cut.
    for (const name of COLLEAGUE_NAMES) {
      for (const role of COLLEAGUE_ROLES) {
        const t = clone(situation);
        t.ask = { ...t.ask, name, role };
        t.brief = `${t.brief} ${COLLEAGUE_NAMES.find((n) => n !== name)} agrees.`;
        const line = feedback(situationFindings(t, plan, content, ID))!.split('\n').find((l) => l.includes('the app keeps for colleagues'))!;
        expect(line, `${name}, ${role}`).toMatch(new RegExp(`keep ${name}, the ${role}, as the one who asks$`));
      }
    }
  });

  test("a brief or ask that repeats the anchor's trigger line is told so in plain words, quoting neither the line nor the reply", () => {
    const run = wordsFrom(LINE, 6);
    const s = clone(situation);
    s.brief += ` ${run}.`;
    s.ask.text += ` ${run}.`;
    const block = feedback(situationFindings(s, plan, content, ID))!;
    expect(block).toBe([
      FEEDBACK_HEAD,
      "- the ask's text: repeats the description it was given; show the situation, do not describe it in those words",
      '- the brief: repeats the description it was given; show the situation, do not describe it in those words',
    ].join('\n'));
    for (const word of run.split(' ').filter((w) => w.length > 3)) expect(block.toLowerCase()).not.toContain(word.toLowerCase());
  });

  test('a question that carries a fact\'s distinctive word is told so, quoting the question\'s own words and saying to leave them out', () => {
    const s = clone(situation);
    const pts = clone(points);
    s.facts.when.text = "Tidewell wants it live by September 30, before its peak season, and its engineers have already built against Larkspur's test system.";
    pts[1].question = 'Why is hitting the September 30th date so critical for Tidewell?';
    expect(feedback(stepFindings(s, pts, 1))).toBe(`${FEEDBACK_HEAD}\n- the question: tells the learner part of the when fact ("September", "30th"); the learner has to ask for it; leave those words out`);
  });

  test('identical feedback lines take one slot: two stray names in one field give one line, and a sixth distinct problem is now sent', () => {
    const s = clone(situation);
    s.ask.text += ' I told Brightway and Halcyon we would answer.';
    expect(situationProblems(s, plan, content, ID).filter((p) => p.startsWith('ask.text: names'))).toHaveLength(2);
    expect(feedback(situationFindings(s, plan, content, ID))).toBe(
      `${FEEDBACK_HEAD}\n- the ask's text: ${strayNameSays('Brightway')}\n- the ask's text: ${strayNameSays('Halcyon')}`,
    );
    const line = (path: string, says: string): Finding => ({ path, problem: `${path}: ${says}`, says });
    const list = [
      line('title', 'one'), line('title', 'one'), line('brief', 'two'), line('brief', 'three'), line('ask.text', 'four'), line('ask.text', 'five'), line('ask.text', 'six'),
    ];
    expect(feedback(list)!.split('\n').slice(1)).toEqual([
      '- the title: one', '- the brief: two', '- the brief: three', "- the ask's text: four", "- the ask's text: five",
    ]);
    // Without the duplicate, the same five are sent: "five" was sixth.
    expect(feedback(list.slice(1))!.split('\n').slice(1)).toEqual(feedback(list)!.split('\n').slice(1));
  });

  test("the loader's sentence about a label becomes a plain line on the label it names", () => {
    const inQuestion = clone(points);
    inQuestion[1].question = `${inQuestion[1].key.label}, then what?`;
    const q = stepFindings(situation, inQuestion, 1).filter((f) => f.problem.includes('appears in'));
    expect(q).toEqual([{ path: 'points.1.notices.0.label', problem: 'points.1: the label "Asked what the 15th is attached to" appears in its question', says: 'appears in the question; a label never does' }]);
    expect(feedback(q)).toBe(`${FEEDBACK_HEAD}\n- the first notice's label: appears in the question; a label never does`);
    const inNudge = clone(points);
    inNudge[1].third!.label = 'Something else depends on it';
    const n = stepFindings(situation, inNudge, 1).filter((f) => f.problem.includes('appears in'));
    expect(n.map((f) => [f.path, f.says])).toEqual([['points.1.notices.2.label', 'appears in a line the mentor says later; a label never does']]);
    expect(feedback(n)).toBe(`${FEEDBACK_HEAD}\n- the third notice's label: appears in a line the mentor says later; a label never does`);
  });

  test('no feedback line and no prompt holds a doubled word', () => {
    const doubled = /\b(\p{L}+)\s+\1\b/iu;
    const lines: string[] = [];
    for (const row of SITUATION_ROWS) {
      const s = clone(situation);
      row.edit(s);
      lines.push(...(feedback(situationFindings(s, row.plan ?? plan, content, ID)) ?? '').split('\n'));
    }
    for (const row of POINT_ROWS) {
      const s = clone(situation);
      const pts = clone(points);
      row.edit(pts, s);
      lines.push(...(feedback(stepFindings(s, pts, row.index)) ?? '').split('\n'));
    }
    for (const line of lines) expect(doubled.test(line), line).toBe(false);
    // An earlier scenario whose ask calls its colleague "the VP Sales" and "our VP Sales": the contrast block takes the article with it.
    const earlier = content.scenario('friday-signature');
    const told: Scenario = { ...clone(earlier), id: 'told', ask: { ...earlier.ask, text: `Ask the ${earlier.ask.role} first; our ${earlier.ask.role} signs. ${earlier.ask.text}` } };
    const prompts = [
      situationPrompt(plan, content, ID),
      situationPrompt({ ...plan, kind: 'contrast_pair', contrastWith: 'told' }, content.withScenarios([told]), ID),
      ...plan.targets.map((_, index) => pointPrompt({ plan, content, situation, index, earlier: points.slice(0, index).map((p) => p.question) })),
    ];
    for (const { system, user } of prompts) {
      for (const line of `${system}\n${user}`.split('\n')) expect(doubled.test(line), line).toBe(false);
    }
    expect(prompts[1].user).toContain('Ask the colleague first; the colleague signs.');
  });

  test('a problem the model cannot act on is not sent: a prompt that does not fit alone gives no feedback, and the ask is repeated as it was', async () => {
    const tooLong = clone(points);
    // Every notice at 2,000 characters: no cut of one text mends the part (Task 49 names a text where one would), so the model is told nothing of it.
    [tooLong[0].key, tooLong[0].second, tooLong[0].third!].forEach((n, k) => void (n.text = `${['alpha', 'bravo', 'delta'][k]} ${'word '.repeat(400)}`));
    const found = stepFindings(situation, tooLong, 0);
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) expect(f.problem).toMatch(/^points\.0: the reading prompt does not fit/);
    expect(feedback(found)).toBeNull();
    // A reply the schema would refuse cannot reach the checks, so this provider hands the point over unparsed.
    const seen: StructuredRequest<unknown>[] = [];
    const replies: unknown[] = [reply, tooLong[0], ...points];
    const spy: Provider = {
      id: 'scripted', model: 'spy',
      listModels: async () => ({ ok: true, value: [] }),
      text: async () => ({ ok: false, reason: 'provider', message: 'not used' }),
      structured: async <T,>(req: StructuredRequest<T>) => {
        seen.push(req as StructuredRequest<unknown>);
        return { ok: true as const, value: replies.shift() as T };
      },
    };
    const r = await generateScenario(spy, plan, content, ID);
    expect(r.ok).toBe(true);
    expect(seen[2].user).toBe(seen[1].user);
    expect(seen[2].user).not.toContain(FEEDBACK_HEAD);
    // With an actionable problem beside it, only the actionable one is sent.
    const both = clone(tooLong);
    both[0].question = 'What does your answer take for granted?';
    expect(feedback(stepFindings(situation, both, 0))).toBe(`${FEEDBACK_HEAD}\n- the question: is about an answer the learner has not given; a mentor's question asks them to think about the situation`);
  });
});

describe('the colleague', () => {
  test('the code names the colleague: the same id always gives the same one, and fifty ids give at least fifteen names and ten roles', () => {
    expect(new Set(COLLEAGUE_NAMES).size).toBe(24);
    expect(new Set(COLLEAGUE_ROLES).size).toBe(12);
    const frozen = JSON.stringify(rawTestContent());
    for (const name of ['Sarah', 'Dana', 'Priya', ...COLLEAGUE_NAMES]) {
      if (COLLEAGUE_NAMES.includes(name)) expect(frozen).not.toMatch(new RegExp(`\\b${name}\\b`));
      else expect(COLLEAGUE_NAMES).not.toContain(name);
    }
    for (const role of COLLEAGUE_ROLES) expect(role).not.toMatch(/counsel|attorney|lawyer|legal/i);
    const ids = Array.from({ length: 50 }, (_, i) => `scenario-${i}`);
    expect(ids.map(colleagueFor)).toEqual(ids.map(colleagueFor));
    for (const c of ids.map(colleagueFor)) {
      expect(COLLEAGUE_NAMES).toContain(c.name);
      expect(COLLEAGUE_ROLES).toContain(c.role);
    }
    expect(new Set(ids.map((id) => colleagueFor(id).name)).size).toBeGreaterThanOrEqual(15);
    expect(new Set(ids.map((id) => colleagueFor(id).role)).size).toBeGreaterThanOrEqual(10);
  });

  test('the contrast block gives the earlier scenario without its colleague: no name, no role, in its title or its ask', () => {
    const earlier = content.scenario('friday-signature');
    const { name, role } = earlier.ask;
    // An earlier scenario whose title and ask say the colleague's name and role, in another case.
    const told: Scenario = {
      ...clone(earlier),
      id: 'told',
      title: `${name}'s Friday deadline`,
      ask: { name, role, text: `${role.toUpperCase()} here. ${earlier.ask.text} Thanks, ${name}.` },
    };
    const withTold = content.withScenarios([told]);
    for (const [c, id] of [[content, 'friday-signature'], [withTold, 'told']] as const) {
      const paired: GeneratePlan = { ...plan, kind: 'contrast_pair', contrastWith: id };
      const { user } = situationPrompt(paired, c, ID);
      const block = user.split('Earlier scenario')[1].split('\nRules:')[0];
      expect(block).toContain(earlier.ask.text);
      expect(block).not.toMatch(new RegExp(`\\b${name}\\b`, 'i'));
      expect(block).not.toMatch(new RegExp(role.replace(/\s+/g, '\\s+'), 'i'));
    }
  });

  test('the model cannot set the name or the role of the colleague: the situation prompt names them and the scenario carries them', async () => {
    const sneaky = { ...clone(reply), ask: { name: 'Evil', role: 'General Counsel', text: reply.ask.text } };
    expect(SituationSchema.parse(sneaky).ask).toEqual({ text: reply.ask.text });
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: sneaky }, ...good().slice(1)]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok && r.value.scenario.ask).toEqual({ name: colleague.name, role: colleague.role, text: reply.ask.text });
    expect(p.calls[0].user).toContain(`The colleague who asks is ${colleague.name}, ${colleague.role}, a business colleague at that company.`);
    // Another id, another colleague, from the same reply (its brief naming that colleague, as the prompt asks).
    const otherId = ['a', 'b', 'c', 'd', 'e'].find((x) => colleagueFor(x).name !== colleague.name)!;
    const other = { ...sneaky, brief: briefFor(colleagueFor(otherId)).brief };
    const q = await generateScenario(new ScriptedProvider([{ purpose: 'generate_scenario', reply: other }, ...good().slice(1)]), plan, content, otherId);
    expect(q.ok && q.value.scenario.ask).toEqual({ ...colleagueFor(otherId), text: reply.ask.text });
  });
});

describe('what each call did is reported, and why a point was dropped', () => {
  test('each call is reported once, after it returns, in order, with the problems found in its reply', async () => {
    // Refused for a label, which no stem can put right.
    const twice = { ...clone(points[1]), third: { ...points[1].third!, label: 'Asked who pays?' } };
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply: badSituation() },
      { purpose: 'generate_scenario', reply: reply },
      { purpose: 'generate_point', reply: points[0] },
      { purpose: 'generate_point', reply: badPoint(1) },
      { purpose: 'generate_point', reply: { nonsense: true } },
      { purpose: 'generate_point', reply: twice },
      { purpose: 'generate_point', reply: points[2] },
    ]);
    const order: string[] = [];
    const watching: Provider = { id: p.id, model: p.model, listModels: () => p.listModels(), text: (r) => p.text(r), structured: (r) => {
      order.push('call');
      return p.structured(r);
    } };
    const attempts: Attempt[] = [];
    const r = await generateScenario(watching, plan, content, ID, { onAttempt: (a) => {
      order.push('report');
      attempts.push(a);
    } });
    expect(order).toEqual(Array.from({ length: 7 }, () => ['call', 'report']).flat());
    expect(attempts).toHaveLength(p.calls.length);
    for (const a of attempts) expect(a.ms).toBeGreaterThanOrEqual(0);
    const lastProblems = stepProblems(situation, [points[0], twice], 1);
    expect(lastProblems).toEqual([expect.stringMatching(/^points\.1\.notices\.2\.label: a label is what the learner did, never a question/)]);
    expect(attempts.map(({ ms: _, ...a }) => a)).toEqual([
      { step: 'situation', ok: false, problems: ['brief: names a real company ("Microsoft"); every company must be invented'], title: 'counterparty' },
      { step: 'situation', ok: true, problems: [], shown: true, title: 'counterparty' },
      { step: 'point', n: 1, ok: true, problems: [] },
      { step: 'point', n: 2, ok: false, problems: stepProblems(situation, [points[0], badPoint(1)], 1) },
      // The re-ask showed the refused reply; after the unusable reply the same ask is sent again, and showed it again. The unusable
      // reply's attempt says which fields the schema refused and by which rule (path and code only; the model's own key is not named).
      {
        step: 'point', n: 2, ok: false, reason: 'unusable', shown: true,
        problems: ['reply did not match the expected shape', 'question: invalid_type', 'key: invalid_type', 'second: invalid_type', 'reveal: invalid_type'],
      },
      { step: 'point', n: 2, ok: false, problems: lastProblems, shown: true, resent: true },
      { step: 'point', n: 3, ok: true, problems: [] },
    ]);
    // The dropped point carries the problems of its last reply, not of the first.
    expect(r.ok && r.value.dropped).toEqual([{ target: plan.targets[1], problems: lastProblems }]);
  });

  test('a failed call is reported with its reason and no problems', async () => {
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: { fail: 'network' } }]);
    await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
    expect(attempts.map(({ ms: _, ...a }) => a)).toEqual([
      { step: 'situation', ok: true, problems: [], title: 'counterparty' },
      { step: 'point', n: 1, ok: true, problems: [] },
      { step: 'point', n: 2, ok: false, reason: 'network', problems: [] },
    ]);
  });

  test("after a dropped point, the next is checked against its own habit card, in the dropped point's place", async () => {
    // A label inside offer-a-yes-if's nudge, and not inside why-now's: checked against the dropped target's card, it would pass.
    const label = 'Between a flat yes and a flat no';
    expect(content.habit('offer-a-yes-if').criteria.find((c) => c.id === 'a-condition')!.nudge).toContain(label);
    expect(JSON.stringify(content.habit('why-now'))).not.toContain(label);
    const third = { ...clone(points[2]), third: { label, text: points[2].third!.text } };
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([
      ...good().slice(0, 2),
      ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: badPoint(1) })),
      ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: third })),
    ]);
    const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    // Named by the plan's index, the third target's (Task 60): before it was named by its place among the points kept, 1.
    const refused = `points.2: the label "${label}" appears in offer-a-yes-if's nudge`;
    expect(attempts.filter((a) => a.n === 3).map((a) => a.problems)).toEqual([[refused], [refused], [refused]]);
  });

  test('a plan with fewer lenses than targets is unusable, with no call', async () => {
    const p = new ScriptedProvider(good());
    const r = await generateScenario(p, { ...plan, lenses: ['stakes', 'assumptions'] }, content, ID);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(!r.ok && r.message).toMatch(/2 lenses for 3 targets/);
    expect(p.calls).toHaveLength(0);
    expect(() => pointPrompt({ plan: { ...plan, lenses: ['stakes'] }, content, situation, index: 2, earlier: [] })).toThrow(/no lens/);
  });
});

describe('the prompts', () => {
  const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;
  /** The measured sentence, word for word, around one trigger line. */
  const SENTENCE = (line: string) => ` Build the situation so that this is true of it: "${line}" The colleague does not say so and the brief does not point it out: the colleague asks for what a business person in that position would ask for, and the message is about that situation as a whole, not about one clause or one legal topic.`;

  test("the situation is built on the anchor's own trigger: one of its card's lines, in the measured sentence, right after the colleague's line", () => {
    const anchorCard = content.habit(plan.anchor);
    expect(anchorCard.when_to_use).toContain(LINE);
    const { system, user } = situationPrompt(plan, content, ID);
    expect(user).toContain(`${SITUATION_KEYS.roleFits}.${SENTENCE(LINE)}\n`);
    expect(system).not.toContain('Build the situation');
    // From the anchor's card and from no other: no companion's line is anywhere in the prompt.
    for (const t of plan.targets.filter((x) => x.habit !== plan.anchor)) {
      for (const l of content.habit(t.habit).when_to_use) expect(`${system}\n${user}`).not.toContain(l);
    }
    // With another target as the anchor, a line of that card is given, and none of the first anchor's.
    const told = situationPrompt({ ...plan, anchor: 'why-now' }, content, ID).user;
    expect(content.habit('why-now').when_to_use.filter((l) => told.includes(SENTENCE(l)))).toHaveLength(1);
    for (const l of anchorCard.when_to_use) expect(told).not.toContain(l);
  });

  test("the line is chosen from the scenario id: one id always gives the same line, and ids range over the card's lines", async () => {
    const lines = content.habit(plan.anchor).when_to_use;
    expect(lines.length).toBeGreaterThan(1);
    const ids = Array.from({ length: 40 }, (_, i) => `g-${i}`);
    const given = ids.map((id) => anchorLine(plan, content, id));
    expect(ids.map((id) => anchorLine(plan, content, id))).toEqual(given);
    expect(new Set(given)).toEqual(new Set(lines));
    // Two ids with different lines: each prompt, and each call the generator makes, carries its own id's line.
    const a = ids[given.indexOf(lines[0])];
    const b = ids[given.indexOf(lines[1])];
    for (const [id, line] of [[a, lines[0]], [b, lines[1]]] as const) {
      expect(situationPrompt(plan, content, id).user).toContain(SENTENCE(line));
      expect(situationPrompt(plan, content, id)).toEqual(situationPrompt(plan, content, id));
      const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }, { purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
      await generateScenario(p, plan, content, id);
      expect(p.calls[0].user).toContain(SENTENCE(line));
      expect(p.calls[0].user).not.toContain(lines.find((l) => l !== line)!);
    }
  });

  test('an anchor card with no trigger line gives no sentence, and the rest of the prompt is unchanged', () => {
    const base = habitCard({ id: 'plain', words: ['alpha', 'beta'] });
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'], anchor: 'plain' };
    const withLine = situationPrompt(one, stubContent([{ ...base, when_to_use: ['Alpha deals near a deadline'] }]), ID);
    const without = situationPrompt(one, stubContent([{ ...base, when_to_use: ['   '] }]), ID);
    expect(withLine.user).toContain(SENTENCE('Alpha deals near a deadline'));
    expect(without.user).not.toContain('Build the situation');
    expect(without.user).not.toContain('The colleague does not say so');
    expect(without.user).toBe(withLine.user.replace(SENTENCE('Alpha deals near a deadline'), ''));
    expect(without.system).toBe(withLine.system);
    expect(anchorLine(one, stubContent([{ ...base, when_to_use: ['   '] }]), ID)).toBeNull();
  });

  test("the line is chosen only among the card's lines the brief's own rules accept", () => {
    const base = habitCard({ id: 'plain', words: ['alpha', 'beta'] });
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'], anchor: 'plain' };
    const sound = 'Alpha deals near a deadline';
    for (const refused of ['You need to sign by Friday', 'Your job is to close it', 'The date is the wrong one', 'An INCORRECT figure is quoted']) {
      expect(briefOnItsFace(refused, 'brief').length, refused).toBeGreaterThan(0);
      const c = stubContent([{ ...base, when_to_use: [refused, sound] }]);
      const ids = Array.from({ length: 40 }, (_, i) => `g-${i}`);
      expect(new Set(ids.map((id) => anchorLine(one, c, id))), refused).toEqual(new Set([sound]));
      // A card with only refused lines gives no sentence.
      const none = stubContent([{ ...base, when_to_use: [refused, ` ${refused} `] }]);
      expect(anchorLine(one, none, ID)).toBeNull();
      expect(situationPrompt(one, none, ID).user).not.toContain('Build the situation');
    }
    expect(briefOnItsFace(sound, 'brief')).toEqual([]);
  });

  test("on the bundled set, every trigger line the situation prompt can give passes the brief's rules, and no situation prompt holds a phrase the device refuses in a brief: no card text quoted", () => {
    const bundled = loadContent(wholeSetRaw());
    const ids = Array.from({ length: 40 }, (_, i) => `g-${i}`);
    // On the export of 2026-11-22 the filter leaves out 54 of the 706 lines; the count depends on the export, so it is not asserted.
    let given = 0;
    for (const card of bundled.teachable()) {
      if (card.kind !== 'habit' || card.criteria.length === 0) continue;
      const one: GeneratePlan = { ...plan, targets: [{ habit: card.id, criterion: card.criteria[0].id, reason: REASON.fits }], topics: [], lenses: ['depth'], anchor: card.id };
      const accepted = card.when_to_use.map((l) => l.trim()).filter((l) => l !== '' && briefOnItsFace(l, 'brief').length === 0);
      const seen = new Set<string>();
      for (const id of ids) {
        const line = anchorLine(one, bundled, id);
        if (line === null) {
          expect(accepted, card.id).toEqual([]);
          continue;
        }
        expect(briefOnItsFace(line, 'brief'), card.id).toEqual([]);
        given++;
        if (seen.has(line)) continue;
        seen.add(line);
        const { user } = situationPrompt(one, bundled, id);
        expect(INSTRUCTS.test(user), card.id).toBe(false);
        expect(/\b(wrong|incorrect)\b/i.test(user.replace(SITUATION_KEYS.noWrong, '')), card.id).toBe(false);
      }
      // Each line it gives is one the rules accept (cut as card text is).
      for (const line of seen) expect(accepted.map((l) => fit(l, 300)), card.id).toContain(line);
    }
    expect(given).toBeGreaterThan(0);
  });

  test("the line is not tied to the colleague's name: over 96 ids, each line of a four-line card comes with at least six names, and names come with more than one line", () => {
    const base = habitCard({ id: 'plain', words: ['alpha', 'beta'] });
    const lines = ['Alpha deals near a deadline', 'Beta deals with a new partner', 'Gamma deals after a launch', 'Delta deals before a renewal'];
    const c = stubContent([{ ...base, when_to_use: lines }]);
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'], anchor: 'plain' };
    const ids = Array.from({ length: 96 }, (_, i) => `scenario-${i}`);
    const namesBy = new Map<string, Set<string>>();
    const linesBy = new Map<string, Set<string>>();
    for (const id of ids) {
      const line = anchorLine(one, c, id)!;
      const { name } = colleagueFor(id);
      namesBy.set(line, (namesBy.get(line) ?? new Set()).add(name));
      linesBy.set(name, (linesBy.get(name) ?? new Set()).add(line));
    }
    expect([...namesBy.keys()].sort()).toEqual([...lines].sort());
    for (const [line, names] of namesBy) expect(names.size, line).toBeGreaterThanOrEqual(6);
    // Were the line read from the same bits as the name, every name would come with exactly one line.
    expect([...linesBy.values()].filter((l) => l.size > 1).length).toBeGreaterThanOrEqual(12);
  });

  test('the line is put in through the same cut as other card text, at 300 characters', () => {
    const base = habitCard({ id: 'plain', words: ['alpha', 'beta'] });
    const long = `${'Alpha deals near a deadline '.repeat(20)}END`;
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'], anchor: 'plain' };
    const c = stubContent([{ ...base, when_to_use: [long] }]);
    const line = anchorLine(one, c, ID)!;
    expect(line.length).toBeLessThanOrEqual(300);
    expect(line.length).toBeGreaterThan(290);
    expect(line.endsWith('…')).toBe(true);
    expect(long.startsWith(line.slice(0, -1))).toBe(true);
    expect(situationPrompt(one, c, ID).user).toContain(SENTENCE(line));
    expect(situationPrompt(one, c, ID).user).not.toContain('END');
  });

  test('the situation prompt carries the plan, the habits, the topic and every situation rule, and asks for no point', () => {
    const { system, user } = situationPrompt(plan, content, ID);
    // Every rule but the look-alike's line on what differs, which only a plan with a flip carries (generate-context.test.ts).
    for (const key of Object.values(SITUATION_KEYS)) expect(`${system}\n${user}`).toEqual(key === SITUATION_KEYS.differs ? expect.not.stringContaining(key) : expect.stringContaining(key));
    expect(user).toContain(KINDS.routine);
    expect(user).toContain('Support level: guided');
    expect(user).toContain('logistics platform');
    expect(user).toContain('API integration partnership');
    for (const t of plan.targets) {
      const card = content.habit(t.habit);
      expect(system).toContain(card.name);
      expect(system).toContain(card.criteria.find((c) => c.id === t.criterion)!.statement);
    }
    const topic = content.card('liability-caps');
    if (topic.kind !== 'topic') throw new Error('liability-caps is a topic card');
    expect(system).toContain(topic.what_it_is);
    expect(system).toContain(topic.pitfalls[0].sign);
    expect(system).not.toContain('"points"');
    for (const lens of plan.lenses) expect(`${system}${user}`).not.toContain(LENS_LINE[lens]);
  });

  test("a point prompt carries the card's own question stems, the criterion, the nudge and smaller steps, and the lens as an angle", () => {
    for (let i = 0; i < plan.targets.length; i++) {
      const { system, user } = pointPrompt({ plan, content, situation, index: i, earlier: [] });
      const card = content.habit(plan.targets[i].habit);
      const criterion = card.criteria.find((c) => c.id === plan.targets[i].criterion)!;
      const stems = Object.values(card.question_stems).flat();
      expect(shownStems(card).length).toBeGreaterThan(0);
      for (const stem of stems) expect(system.includes(`- ${stem}\n`), stem).toBe(shownStems(card).includes(stem));
      expect(system).toContain(card.name);
      expect(system).toContain(card.one_line);
      expect(system).toContain(criterion.statement);
      expect(system).toContain(criterion.nudge);
      for (const step of criterion.smaller_steps) expect(system).toContain(step);
      expect(system).toContain(POINT_KEYS.stems);
      expect(system).toContain(POINT_KEYS.misses);
      expect(user).toContain(`Angle for the question: ${LENS_LINE[plan.lenses[i]]}.`);
      // Every rule but the look-alike's written question, which only its first point carries (generate-context.test.ts).
      for (const key of Object.values(POINT_KEYS).filter((k) => k !== POINT_KEYS.earlier)) expect(`${system}\n${user}`).toEqual(key === POINT_KEYS.written ? expect.not.stringContaining(key) : expect.stringContaining(key));
      // Only this point's card.
      for (const other of plan.targets.filter((_, j) => j !== i)) expect(system).not.toContain(content.habit(other.habit).one_line);
      // The situation as written: title, ask line, brief and all six facts.
      expect(user).toContain(situation.title);
      expect(user).toContain(`${situation.ask.name} (${situation.ask.role}) asks: ${situation.ask.text}`);
      expect(user).toContain(situation.brief);
      for (const w of ['who', 'what', 'when', 'where', 'why', 'how'] as const) expect(user).toContain(`- ${w}: ${situation.facts[w].text}`);
    }
  });

  test('a card with a single question stem gives a prompt with that one stem', () => {
    const single = { ...habitCard({ id: 'single', words: ['alpha', 'beta'] }), question_stems: { whether: ['Has anyone asked the people who carry it?'] } };
    const c = stubContent([single]);
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'single', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'] };
    const { system } = pointPrompt({ plan: one, content: c, situation, index: 0, earlier: [] });
    expect(system).toContain(`${POINT_KEYS.stems}:\n- Has anyone asked the people who carry it?\n`);
  });

  test('a stem the device would refuse as a question is not shown, and the sound stems of the same card are', () => {
    const refusedStem = 'How would your advice change if the company had three years of cash instead of six months?';
    const sound = ['Who carries it?', 'Why this date?'];
    const base = habitCard({ id: 'mixed-stems', words: ['alpha', 'beta'] });
    const card = { ...base, question_stems: { who: [sound[0]], how: [refusedStem], why: [sound[1]] } };
    const c = stubContent([card]);
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'mixed-stems', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'] };
    const { system } = pointPrompt({ plan: one, content: c, situation, index: 0, earlier: [] });
    expect(system).not.toContain(refusedStem);
    expect(shownStems(c.habit('mixed-stems'))).toEqual(sound);
    for (const s of sound) expect(system).toContain(`- ${s}\n`);
  });

  test('on the bundled set, every stem left out is one the step check refuses and every stem shown is one it accepts: no card text quoted', () => {
    const bundled = loadContent(wholeSetRaw());
    // The step's own check, run on a stem written as a point's question.
    const refused = (stem: string) => {
      const pts = clone(points);
      pts[0].question = stem;
      return stepProblems(situation, pts, 0).some((x) => /^points\.0\.question: (holds \d question marks|is about an answer|uses "wrong"|opens with a premise)/.test(x));
    };
    let checked = 0;
    // How many stems are left out depends on the export, so it is not asserted here.
    for (const card of bundled.teachable()) {
      if (card.kind !== 'habit') continue;
      const shown = shownStems(card);
      const all = Object.values(card.question_stems).flat();
      for (const stem of shown) expect(refused(stem), `${card.id}: ${stem}`).toBe(false);
      // A stem is also left out when more than eight pass; then the shown list is full.
      for (const stem of all.filter((x) => !shown.includes(x))) expect(refused(stem) || shown.length === 8, `${card.id}: ${stem}`).toBe(true);
      for (const criterion of card.criteria) {
        const one: GeneratePlan = { ...plan, targets: [{ habit: card.id, criterion: criterion.id, reason: REASON.fits }], topics: [], lenses: ['depth'] };
        const { system } = pointPrompt({ plan: one, content: bundled, situation, index: 0, earlier: [] });
        for (const stem of all) expect(system.includes(`- ${stem}\n`), `${card.id}/${criterion.id}: ${stem}`).toBe(shown.includes(stem));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  test('the stems shown are those the question rules accept on their face: the same rules, no second list', () => {
    const card = stubContent([{
      ...habitCard({ id: 'mixed', words: ['alpha', 'beta'] }),
      question_stems: {
        who: ['Who carries it?', 'Who does your answer leave out?', 'Given the deadline, who carries it?'],
        what: ['What is wrong with the date?', 'What changes? And for whom?', 'Whether it holds.'],
        why: ['Did you ask why?', 'Why this date?', 'Considering the cost, why this date?'],
        how: ['Based on the draft, how would you counter?', 'Since the deal is small, how much does it matter?'],
      },
    }]).habit('mixed');
    expect(shownStems(card)).toEqual(['Who carries it?', 'Why this date?']);
    // Each one left out is refused by the step's own check when written as a point's question.
    for (const stem of Object.values(card.question_stems).flat().filter((x) => !shownStems(card).includes(x))) {
      const pts = clone(points);
      pts[0].question = stem;
      expect(stepProblems(situation, pts, 0).some((x) => /^points\.0\.question: (holds \d question marks|is about an answer|uses "wrong"|opens with a premise)/.test(x)), stem).toBe(true);
    }
  });

  test('every opener of a premise, in any case, makes a question one the step check refuses and a stem the prompt leaves out; a question word after it does not', () => {
    for (const opener of PREMISE_OPENERS) {
      for (const written of [opener, opener.toUpperCase(), opener.charAt(0).toUpperCase() + opener.slice(1)]) {
        const question = `${written} the trade show, why the 15th?`;
        const pts = clone(points);
        pts[1].question = question;
        expect(stepProblems(situation, pts, 1), question).toContain(`points.1.question: ${PREMISE_SAYS}`);
        const card = stubContent([{ ...habitCard({ id: 'opens', words: ['alpha', 'beta'] }), question_stems: { why: [question, 'Why the 15th?'] } }]).habit('opens');
        expect(shownStems(card), question).toEqual(['Why the 15th?']);
      }
    }
    expect([...PREMISE_OPENERS]).toEqual(['given', 'considering', 'since', 'because', 'knowing', 'as', 'with', 'in light of', 'based on', 'now that', 'assuming', 'seeing that']);
    // A word that only begins like an opener is not one.
    for (const question of ['Assumptions aside, who pays?', 'Within the week, who pays?', 'Asked plainly, who pays?', 'Sincerely, who pays?']) {
      const pts = clone(points);
      pts[0].question = question;
      expect(stepProblems(situation, pts, 0).filter((x) => x.includes('opens with a premise')), question).toEqual([]);
    }
  });

  test("the feedback for a premise says what to do in plain words and quotes nothing of the question", () => {
    const pts = clone(points);
    pts[1].question = 'With the deadline so close, what would you give up?';
    expect(feedback(stepFindings(situation, pts, 1))).toBe(`${FEEDBACK_HEAD}\n- the question: ${PREMISE_SAYS}`);
  });

  test('the premise line points at the card\'s own questions when the prompt shows them, and is the plain line when it shows none', () => {
    expect(PREMISE_SAYS).toBe('opens with a premise; ask the question alone: begin with one of the ways an experienced counsel asks this, listed above, and state nothing before it');
    expect(PREMISE_SAYS_PLAIN).toBe(PREMISE_SAYS_BEFORE);
    const base = habitCard({ id: 'premised', words: ['alpha', 'beta'] });
    const sound = { ...base, question_stems: { who: ['Who carries it?'] } };
    const refused = { ...base, question_stems: { what: ['What would your advice be?', 'Is that wrong?'], whether: ['Whether it holds.'] } };
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'premised', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'] };
    const asked = (card: Parameters<typeof stubContent>[0][number]) => {
      const c = stubContent([card]);
      const point = { ...clone(points[0]), question: 'With the deadline so close, what would you give up?' };
      return feedback(pointFindings({ point, target: 0, situation, plan: one, content: c, kept: [] })) ?? '';
    };
    expect(asked(sound)).toContain(`- the question: ${PREMISE_SAYS}`);
    expect(asked(refused)).toContain(`- the question: ${PREMISE_SAYS_BEFORE}`);
    expect(asked(refused)).not.toContain('listed above');
    // The stems sit in the system text, which the model reads before the user text the feedback is appended to.
    const shown = pointPrompt({ plan: one, content: stubContent([sound]), situation, index: 0, earlier: [] });
    expect(shown.system).toContain(`${POINT_KEYS.stems}:\n- Who carries it?`);
    expect(shown.user).not.toContain(POINT_KEYS.stems);
  });

  test('a card whose every stem is refused gives a prompt with no stems block, the rest unchanged, inside its slots', () => {
    const base = habitCard({ id: 'refused', words: ['alpha', 'beta'] });
    const refused = { ...base, question_stems: { what: ['What would your advice be?', 'Is that wrong?'], whether: ['Whether it holds.'] } };
    const sound = { ...base, question_stems: { who: ['Who carries it?'] } };
    const one: GeneratePlan = { ...plan, targets: [{ habit: 'refused', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'] };
    const none = pointPrompt({ plan: one, content: stubContent([refused]), situation, index: 0, earlier: [] });
    const withOne = pointPrompt({ plan: one, content: stubContent([sound]), situation, index: 0, earlier: [] });
    expect(none.system).not.toContain(POINT_KEYS.stems);
    expect(none.system).toContain('What the mentor will say later');
    expect(none.system).toBe(withOne.system.replace(`${POINT_KEYS.stems}:\n- Who carries it?\n`, ''));
    expect(none.user).toBe(withOne.user);
    expect(none.system.length).toBeLessThanOrEqual(capOf('role') + capOf('card') + 2);
  });

  test('the point prompt puts the habit first, lets the angle go when it does not fit, and asks for no fact', () => {
    const { system } = pointPrompt({ plan, content, situation, index: 0, earlier: [] });
    const at = (k: string) => system.indexOf(k);
    expect(at(POINT_KEYS.habitThinking)).toBeGreaterThan(-1);
    expect(at(POINT_KEYS.habitThinking)).toBeLessThan(at(POINT_KEYS.lens));
    expect(at(POINT_KEYS.lens)).toBeLessThan(at(POINT_KEYS.lensFit));
    expect(at(POINT_KEYS.lensFit)).toBeLessThan(at(POINT_KEYS.onlySituation));
    expect(system).toContain(POINT_KEYS.noFact);
  });

  test("the point prompt's own rules use no phrase the device refuses in a question, and describe a label only in words", () => {
    const { system } = pointPrompt({ plan, content, situation, index: 1, earlier: [] });
    const rules = system.split('\n\nHabit:')[0];
    for (const line of rules.split('\n')) expect(ABOUT_AN_ANSWER.test(line), line).toBe(false);
    expect(rules).toContain(POINT_KEYS.label);
    // No opening verb to copy as a label, and no ellipsis anywhere in the rules.
    expect(rules).not.toMatch(/Saw that|Named…|Asked…|Tied…|\.\.\./);
    expect(rules).not.toContain('…');
  });

  test('the situation prompt says the brief only describes and names the colleague, and uses no phrase the device refuses in a brief', () => {
    const { system, user } = situationPrompt(plan, content, ID);
    expect(system).toContain(SITUATION_KEYS.habits);
    expect(user).toContain(SITUATION_KEYS.describes);
    expect(user).toContain(SITUATION_KEYS.noInstruction);
    expect(user).toContain(SITUATION_KEYS.noFacts);
    expect(user).toContain(`The colleague who asks is ${colleague.name}, ${colleague.role}`);
    // The role and the deal fit; the brief is about this colleague; the ask gives what and when, and no reasons.
    const at = (k: string) => user.indexOf(k);
    expect(at(SITUATION_KEYS.colleague)).toBeGreaterThan(-1);
    expect(at(SITUATION_KEYS.colleague)).toBeLessThan(at(SITUATION_KEYS.roleFits));
    for (const k of [SITUATION_KEYS.briefColleague, SITUATION_KEYS.askOnly, SITUATION_KEYS.noReasons, SITUATION_KEYS.reasonsAreFacts, SITUATION_KEYS.briefNoReasons]) {
      expect(user).toContain(k);
    }
    expect(`${system}\n${user}`).not.toMatch(/you need to|you must|you should|your task|your job/i);
    expect(system).toContain('"ask": { "text": ');
    expect(system).not.toContain('"name"');
  });

  test('no prompt holds a worked example', () => {
    const prompts = [situationPrompt(plan, content, ID), pointPrompt({ plan, content, situation, index: 2, earlier: points.slice(0, 2).map((p) => p.question) })];
    for (const { system, user } of prompts) {
      const all = `${system}\n${user}`;
      // A double-quoted run of five words or more, other than a placeholder in angle brackets, is an example to copy.
      // The anchor's trigger line is quoted on purpose (the measured sentence): it is card text, not an example.
      const quoted = [...all.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]).filter((q) => !q.startsWith('<') && q !== LINE && q.trim().split(/\s+/).length >= 5);
      expect(quoted).toEqual([]);
      expect(all).not.toMatch(/For example|e\.g\./);
      expect(all).not.toContain('discount ends at renewal');
    }
  });

  test('each prompt fits its slots with the longest cards in the content and six targets', () => {
    const huge = (n: number) => `${'long words here '.repeat(Math.ceil(n / 16))}`.slice(0, n);
    const cards = Array.from({ length: 6 }, (_, i) => {
      const c = habitCard({ id: `big-${i}`, words: ['alpha', 'beta'] });
      return {
        ...c,
        name: huge(400),
        one_line: huge(3000),
        when_to_use: [huge(3000), huge(2000)],
        // Each a question the device would accept, so that all are candidates to be shown.
        question_stems: { who: Array.from({ length: 5 }, () => `${huge(899)}?`), what: Array.from({ length: 5 }, () => `${huge(899)}?`) },
        criteria: c.criteria.map((x) => ({ ...x, statement: huge(3000), nudge: huge(3000), smaller_steps: [huge(3000), huge(3000)] })),
      };
    });
    const topic = { ...topicCard('big-topic', ['gamma', 'delta'], []), what_it_is: huge(4000), pitfalls: [{ sign: huge(3000), remedy: huge(3000) }] };
    const big = stubContent([...cards, topic]);
    const earlierScenario: Scenario = { ...big.sampleScenario(), id: 'earlier', title: huge(2000), ask: { name: huge(300), role: huge(300), text: huge(3000) } };
    const bigContent = big.withScenarios([earlierScenario]);
    const wide: GeneratePlan = {
      ...plan,
      level: 'independent',
      kind: 'contrast_pair',
      targets: cards.map((c) => ({ habit: c.id, criterion: 'c1', reason: REASON.fits })),
      topics: ['big-topic'],
      contrastWith: 'earlier',
      lenses: [...LENSES].sort((a, b) => LENS_LINE[b].length - LENS_LINE[a].length),
      anchor: 'big-0',
    };
    // A situation at every cap of its shape.
    const fact = { question: huge(200), text: huge(300), matters: true, why: huge(300), who_knows: huge(120) };
    const longest: Situation = {
      ...clone(situation),
      title: huge(120),
      ask: { name: huge(60), role: huge(80), text: huge(440) },
      brief: huge(900),
      facts: { who: fact, what: fact, when: fact, where: fact, why: fact, how: fact },
    };
    expect(GivenSituationSchema.safeParse(longest).success).toBe(true);
    const sp = situationPrompt(wide, bigContent, ID);
    expect(sp.system.length).toBeLessThanOrEqual(capOf('role') + capOf('card') + 2);
    expect(sp.user.length).toBeLessThanOrEqual(capOf('scenario') + 'SCENARIO\n'.length);
    for (const key of Object.values(SITUATION_KEYS)) expect(`${sp.system}\n${sp.user}`).toEqual(key === SITUATION_KEYS.differs ? expect.not.stringContaining(key) : expect.stringContaining(key));
    expect(sp.user).toContain(SENTENCE(anchorLine(wide, bigContent, ID)!));
    expect(anchorLine(wide, bigContent, ID)!.length).toBeLessThanOrEqual(300);
    expect(anchorLine(wide, bigContent, ID)!.endsWith('…')).toBe(true);
    expect(sp.user).toContain(KINDS.contrast_pair);
    for (let i = 0; i < 6; i++) {
      const earlier = Array.from({ length: i }, (_, j) => `${j} ${huge(296)}`);
      const pp = pointPrompt({ plan: wide, content: bigContent, situation: longest, index: i, earlier });
      expect(pp.system.length).toBeLessThanOrEqual(capOf('role') + capOf('card') + 2);
      expect(pp.user.length).toBeLessThanOrEqual(capOf('scenario') + capOf('point') + 'SCENARIO\n\n\nPOINT\n'.length);
      for (const key of Object.values(POINT_KEYS).filter((k) => i > 0 || k !== POINT_KEYS.earlier)) expect(`${pp.system}\n${pp.user}`).toEqual(key === POINT_KEYS.written ? expect.not.stringContaining(key) : expect.stringContaining(key));
      expect(pp.user).toContain(`Angle for the question: ${LENS_LINE[wide.lenses[i]]}.`);
      // Nothing of the situation is dropped: every fact is there, and only the brief may be cut.
      for (const w of ['who', 'what', 'when', 'where', 'why', 'how'] as const) expect(pp.user).toContain(`- ${w}: ${fact.text}`);
      // Every earlier question is there, at least its start.
      for (const q of earlier) expect(pp.user).toContain(q.slice(0, 40));
      // Eight stems at most, of the ten the card holds.
      const stems = pp.system.split(`${POINT_KEYS.stems}:\n`)[1].split('\nWhat the mentor will say later')[0].split('\n');
      expect(stems).toHaveLength(8);
    }
  });

  test('the situation prompt is the same whatever the learner has done before', () => {
    expect(situationPrompt.length).toBe(3);
    const before = situationPrompt(plan, content, ID);
    const records: HabitRecord[] = Array.from({ length: 100 }, (_, i) => ({
      habit: plan.targets[i % 3].habit,
      state: 'practised',
      evidence: [{ sessionId: `s${i}`, scenarioId: 'friday-signature', at: i, outcome: 'unaided', help: [], quote: `marker-${i}` }],
    }));
    const after = (situationPrompt as (...a: unknown[]) => ReturnType<typeof situationPrompt>)(plan, content, ID, records);
    expect(after).toEqual(before);
    expect(`${after.system}${after.user}`).not.toContain('marker-');
    expect(pointPrompt.length).toBe(1);
  });
});

describe('text the model writes is trimmed before it is checked, so what is checked is what is kept', () => {
  test('every string of both replies loses its outer white space and its inner runs become one space', () => {
    const p = clone(points[0]);
    p.key.label = ' Identified dependency on external infrastructure';
    p.question = `  Say a load spoils next spring:\n\twho at Larkspur   gets the first call, and who pays?  `;
    p.reveal = `${p.reveal}\n\n`;
    const parsed = WrittenPointSchema.parse(p);
    expect(parsed.key.label).toBe('Identified dependency on external infrastructure');
    expect(parsed.question).toBe('Say a load spoils next spring: who at Larkspur gets the first call, and who pays?');
    expect(parsed.reveal).toBe(points[0].reveal);
    const s = clone(reply);
    s.brief = `  ${s.brief.replace('. ', '.\n\n  ')}  `;
    s.facts.who.who_knows = ' The claims lead ';
    s.advise.good_points[0] = `\t${s.advise.good_points[0]}`;
    const sp = SituationSchema.parse(s);
    expect(sp.brief).toBe(reply.brief);
    expect(sp.facts.who.who_knows).toBe('The claims lead');
    expect(sp.advise.good_points[0]).toBe(reply.advise.good_points[0]);
  });

  test('a label that is only white space is refused as empty', () => {
    const p = clone(points[0]);
    p.second.label = ' \n\t ';
    expect(WrittenPointSchema.safeParse(p).success).toBe(false);
    const s = clone(reply);
    s.ask.text = '   ';
    expect(SituationSchema.safeParse(s).success).toBe(false);
  });

  test("run 4's label with a leading space is kept without it", async () => {
    const pts = clone(points);
    pts[0].second.label = ' Identified dependency on external infrastructure';
    const sit = { ...clone(reply), counterparty: `  ${reply.counterparty}   ` };
    const r = await generateScenario(new ScriptedProvider([{ purpose: 'generate_scenario', reply: sit }, ...pts.map((x) => ({ purpose: 'generate_point' as const, reply: x }))]), plan, content, ID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.scenario.points[0].notices[1].label).toBe('Identified dependency on external infrastructure');
    expect(r.value.scenario.title).toBe(`${DEAL}: ${reply.counterparty}`);
  });
});

describe('the situation is handed over as soon as it has passed its checks', () => {
  test('onSituation is called once, after the accepted situation and before the first point is asked for', async () => {
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: badSituation() }, ...good()]);
    const seen: string[] = [];
    const watching: Provider = { id: p.id, model: p.model, listModels: () => p.listModels(), text: (r) => p.text(r), structured: (r) => {
      seen.push(`call ${r.purpose}`);
      return p.structured(r);
    } };
    const r = await generateScenario(watching, plan, content, ID, { onSituation: () => void seen.push('situation') });
    expect(r.ok).toBe(true);
    expect(seen).toEqual(['call generate_scenario', 'call generate_scenario', 'situation', 'call generate_point', 'call generate_point', 'call generate_point']);
  });

  test('onSituation is not called when the situation is refused three times', async () => {
    const drafts: SituationDraft[] = [];
    const p = new ScriptedProvider([...[badSituation(), badSituation(), badSituation()].map((reply): ScriptEntry => ({ purpose: 'generate_scenario', reply }))]);
    const r = await generateScenario(p, plan, content, ID, { onSituation: (d) => void drafts.push(d) });
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(drafts).toEqual([]);
  });

  test("what it hands over never changes: every field of the draft equals the same field of the scenario kept, with or without a dropped point", async () => {
    const runs: ScriptEntry[][] = [
      good(),
      [good()[0], good()[1], ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: badPoint(1) })), good()[3]],
    ];
    for (const script of runs) {
      let draft: SituationDraft | null = null;
      let atCall: SituationDraft | null = null;
      const r = await generateScenario(new ScriptedProvider(script), plan, content, ID, { onSituation: (d) => {
        draft = d;
        atCall = structuredClone(d);
      } });
      expect(r.ok).toBe(true);
      if (!r.ok || draft === null) throw new Error('no draft');
      const d: SituationDraft = draft;
      const final = r.value.scenario;
      expect(Object.keys(d).sort()).toEqual(Object.keys(final).filter((k) => k !== 'points' && k !== 'points_planned').sort());
      expect(d).not.toHaveProperty('points');
      // Known only once the points are written, so a draft does not carry it.
      expect(d).not.toHaveProperty('points_planned');
      for (const key of Object.keys(final) as (keyof Scenario)[]) {
        if (key === 'points' || key === 'points_planned') continue;
        expect(d[key as keyof SituationDraft], key).toEqual(final[key]);
      }
      expect(d).toMatchObject({ id: ID, level: 'guided', kind: 'routine', source: 'generated', generator_model: 'scripted', reviewed: false, ask: { name: colleague.name, role: colleague.role } });
      // And nothing the generator did after the call changed it.
      expect(d).toEqual(atCall);
    }
  });

  test('a throwing onSituation, onProgress or onAttempt does not stop or change the generation', async () => {
    const plain = await generateScenario(new ScriptedProvider(good()), plan, content, ID);
    const boom = () => {
      throw new Error('caller failed');
    };
    for (const opts of [{ onSituation: boom }, { onProgress: boom }, { onAttempt: boom }, { onSituation: boom, onProgress: boom, onAttempt: boom }]) {
      const p = new ScriptedProvider(good());
      const r = await generateScenario(p, plan, content, ID, opts);
      expect(r).toEqual(plain);
      expect(p.calls).toHaveLength(4);
    }
  });
});

describe('the questions are written for a situation already written and checked', () => {
  /** A provider that records every request it is sent. */
  const recording = (script: ScriptEntry[]) => {
    const p = new ScriptedProvider(script);
    const sent: StructuredRequest<unknown>[] = [];
    const as: Provider = { id: p.id, model: p.model, listModels: () => p.listModels(), text: (r) => p.text(r), structured: (r) => {
      sent.push(r as StructuredRequest<unknown>);
      return p.structured(r);
    } };
    return { p: as, sent };
  };
  /** The situation a first run hands over, that run stopped at once, as the session screen stops it. */
  async function handedOver(): Promise<{ draft: SituationDraft; situation: Situation }> {
    const ctrl = new AbortController();
    let out: { draft: SituationDraft; situation: Situation } | null = null;
    const r = await generateScenario(new ScriptedProvider(good()), plan, content, ID, {
      signal: ctrl.signal,
      onSituation: (draft, given) => {
        out = { draft, situation: given };
        ctrl.abort();
      },
    });
    expect(r).toMatchObject({ ok: false, reason: 'cancelled' });
    if (out === null) throw new Error('nothing handed over');
    return out;
  }

  test('with the situation passed back, only question calls are made, and the scenario equals the draft in every draft field', async () => {
    const { draft, situation: given } = await handedOver();
    const { p, sent } = recording(good().slice(1));
    const progress: GenerateProgress[] = [];
    const r = await generateScenario(p, plan, content, ID, { situation: given, onProgress: (at) => void progress.push(at) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(sent.map((x) => x.purpose)).toEqual(['generate_point', 'generate_point', 'generate_point']);
    expect(progress).toEqual([1, 2, 3].map((n) => ({ step: 'point', n, of: 3 })));
    const { points: _p, points_planned: _n, ...rest } = r.value.scenario;
    expect(rest).toEqual(draft);
    // And the whole run, written in one go, gives the same scenario.
    const whole = await generateScenario(new ScriptedProvider(good()), plan, content, ID);
    expect(whole.ok && whole.value).toEqual(r.value);
  });

  test('a retry on the same situation sends point prompts byte-identical to those of an uninterrupted run', async () => {
    const whole = recording(good());
    await generateScenario(whole.p, plan, content, ID);
    const { situation: given } = await handedOver();
    const retried = recording(good().slice(1));
    await generateScenario(retried.p, plan, content, ID, { situation: given });
    const prompts = (rs: StructuredRequest<unknown>[]) => rs.filter((x) => x.purpose === 'generate_point').map((x) => [x.system, x.user]);
    expect(prompts(retried.sent)).toHaveLength(3);
    expect(prompts(retried.sent)).toEqual(prompts(whole.sent));
  });

  test.each([
    ['a brief that names a real company', () => badSituation()],
    ['another colleague', () => ({ ...clone(situation), ask: { ...clone(situation.ask), name: colleague.name === 'Ravi' ? 'Ingrid' : 'Ravi' } })],
    ['another role', () => ({ ...clone(situation), ask: { ...clone(situation.ask), role: `${colleague.role} and Owner` } })],
    ['a title that is empty', () => ({ ...clone(situation), title: '   ' })],
    ['no facts', () => ({ ...clone(situation), facts: {} }) as unknown as Situation],
  ])('a situation not produced by this run (%s) is refused by the step checks before any call', async (_n, tampered) => {
    const { p, sent } = recording(good().slice(1));
    const r = await generateScenario(p, plan, content, ID, { situation: tampered() });
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(sent).toEqual([]);
  });

  test('onSituation hands over the situation as the code completed it, with the colleague it chose', async () => {
    let given: Situation | null = null;
    const r = await generateScenario(new ScriptedProvider(good()), plan, content, ID, { onSituation: (_d, s) => void (given = s) });
    expect(r.ok).toBe(true);
    expect(given).not.toBeNull();
    expect(given).toEqual(situation);
  });
});


describe("a question with a finding is repaired on the device: its premise trimmed, or the card's stem the model meant", () => {
  /** Point 2 (why-now), with nothing wrong but its question. */
  const at1 = (question: string): WrittenPoint => ({ ...clone(points[1]), question });
  const ABOUT = 'is about the learner; a notice states the specific in this situation';
  const withNotice = (p: WrittenPoint): WrittenPoint => ({ ...p, second: { ...p.second, text: 'The learner ties the 15th to the trade show.' } });
  const run = async (script: ScriptEntry[], pl: GeneratePlan = plan, c = content, id = ID) => {
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider(script);
    const r = await generateScenario(p, pl, c, id, { onAttempt: (a) => void attempts.push(a) });
    return { r, p, attempts };
  };
  const point2 = (attempts: Attempt[]) => attempts.filter((a) => a.n === 2).map(({ ms: _, ...a }) => a);
  /** The frozen content with why-now's stems replaced. */
  const whyNowStems = (why: string[]) => {
    const raw = rawTestContent();
    const cards = (raw.cards as { id: string; question_stems: Record<string, string[]> }[]).map((c) => structuredClone(c));
    cards.find((c) => c.id === 'why-now')!.question_stems = { why };
    return loadContent({ ...raw, cards });
  };
  const STEM = 'Why this date and not the next one?';

  test.each([
    ['Given what we know, who pays?', 'Who pays?'],
    // The measured first replies of two lost points (check 8, gemma4:12b-mlx): the model's own question, after its premise.
    ["Given the friction between the engineering team's technical limits and the sales requirements, what fact, if you learned it, would change who should decide how to proceed?", 'What fact, if you learned it, would change who should decide how to proceed?'],
    ['Given that AegisFlow has limited resources for manual support, how could this deal be structured so that performing actually pays the other side more than breaching?', 'How could this deal be structured so that performing actually pays the other side more than breaching?'],
    ['Considering the deadline, could we sign later?', 'Could we sign later?'],
  ])('a premise is trimmed up to the first comma before a question word or an auxiliary: %s', (q, trimmed) => {
    expect(trimPremise(q)).toBe(trimmed);
  });

  test.each([
    ['a premise with no comma before its question word', 'Given the trade show why the 15th?'],
    ['a comma followed by no question word or auxiliary', 'Given the trade show, the 15th matters why?'],
  ])('no trim: %s', (_n, q) => expect(trimPremise(q)).toBeNull());

  test.each([
    // A word that points back at the premise, with nothing before it in what is left that it could point at.
    ['which of the two', 'Given that both the CISO and the Head of Sales hold a veto, which of the two would the board back if each insists on the original language?'],
    ['she, he', 'Given that Ingrid owns the renewal and Kwame owns the pricing, what does she lose if he blocks the discount?'],
    ['its', 'Given that the vendor already holds its own audit rights, what would its counsel want to change first?'],
    ['the latter', 'Given that the licence runs five years and the services run two, how does the latter limit our renewal leverage?'],
    ['then, last', 'Since the client signs on Friday, what would you want settled before then?'],
    ['it, early', 'Given that NexaCloud fears losing its client base, how might it push on the royalty structure?'],
    ['him', 'Given that Hiroshi wants to sign by Friday, how should you tell him about the open risk?'],
    ["they've", "Given that the other side set the price, what would they've priced in?"],
    ["they’re", 'Given the deadline, why they’re pushing so hard on this clause?'],
    // A premise that sets up a change the question depends on.
    ['assuming', 'Assuming the vendor refuses to fix the price, would the board still sign the deal?'],
    ['with', 'With the date moved up a week, what would you ask the client first?'],
  ])('a trim that rested on its premise is not taken (%s)', (_n, q) => {
    expect(trimPremise(q), q).not.toBeNull();
    expect(trimTaken(q), q).toBeNull();
  });

  test.each(['they', 'them', 'their', 'theirs', 'he', 'she', 'him', 'her', 'hers', 'his', 'its', 'each', 'both', 'either', 'neither'])(
    'a trim that holds "%s" is not taken with nothing before it to point at, and is taken with a noun phrase or a name before it',
    (word) => {
      expect(trimTaken(`Given the trade show, how would ${word} be paid at the end of it?`)).toBeNull();
      expect(trimTaken(`Given the trade show, how would the carrier and ${word} be paid at the end of it?`)).not.toBeNull();
      expect(trimTaken(`Given the trade show, how would Larkspur and ${word} be paid at the end of it?`)).not.toBeNull();
    },
  );

  test.each(['former', 'latter', 'the two'])('a trim that holds "%s" is not taken, whatever stands before it', (word) => {
    expect(trimTaken(`Given the trade show, how would the carrier and ${word} be paid at the end of it?`)).toBeNull();
  });
  test('"there" that is not existential is not taken, whatever stands before it', () => {
    expect(trimTaken('Given the trade show, how would the carrier get paid there at the end of it?')).toBeNull();
  });

  test.each(["they've", "they're", "they'd", "they'll", "he's", "she's", 'they’ve', 'she’d'])('a trim that holds the contraction "%s" is not taken with nothing before it to point at', (word) => {
    expect(trimTaken(`Given the trade show, how much would ${word} want for the delay at Larkspur?`)).toBeNull();
    expect(trimTaken(`Given the trade show, how much would the carrier say ${word} want for the delay?`)).not.toBeNull();
  });

  test.each(['those', 'these', 'such'])('"%s" with a noun is taken only when the noun is in what is left, the ask or the brief; with none after it, never', (word) => {
    const q = `Given the trade show, what would ${word} protections cost us at the end?`;
    expect(trimTaken(q)).toBeNull();
    expect(trimTaken(q, 'Can we trigger the protections we negotiated?')).not.toBeNull();
    expect(trimTaken(`Given the trade show, which protections hold, and what would ${word} protections cost?`)).not.toBeNull();
    expect(trimTaken(`Given the trade show, what protection holds when ${word} protections lapse?`)).not.toBeNull();
    expect(trimTaken(`Given the trade show, how much would we pay for ${word}?`, `${word} protections`)).toBeNull();
  });

  test('the repair judges "those" by the ask and the brief: a noun the brief names lets the trim stand', async () => {
    const q = 'Given the trade show, why should the 15th decide those cargo terms at all?';
    expect(situation.brief).toMatch(/cargo/);
    expect(trimTaken(q)).toBeNull();
    const { r, p } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
    expect(p.calls).toHaveLength(4);
    expect(r.ok && r.value.scenario.points[1].question).toBe('Why should the 15th decide those cargo terms at all?');
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [PREMISE_SAYS], how: 'trimmed' }]);
  });

  test('"there" before or after a form of be, or after a modal, is existential and points at nothing; elsewhere it refuses', () => {
    expect(trimTaken('Given the vote, is there a date that both sides could accept?')).toBe('Is there a date that both sides could accept?');
    expect(trimTaken('Given the vote, what would there be left to trade?')).toBe('What would there be left to trade?');
    expect(trimTaken('Given the vote, how many dates there are that work?')).not.toBeNull();
    // After a modal alone, with no form of be beside it.
    expect(trimTaken('Given the vote, how much could there remain for the carrier?')).toBe('How much could there remain for the carrier?');
    expect(trimTaken('Given the vote, what would the vendor lose there?')).toBeNull();
  });

  test.each(['assuming', 'with', 'now that', 'suppose', 'supposing', 'imagine', 'if', 'should', 'were', 'had'])('a trim whose premise opens "%s" is not taken', (lead) => {
    const q = `${lead.charAt(0).toUpperCase()}${lead.slice(1)} the vendor walked away, what would the board want first from Larkspur?`;
    expect(trimPremise(q)).not.toBeNull();
    expect(trimTaken(q)).toBeNull();
    // The same premise led by "Given" is judged as before, and stands.
    expect(trimTaken('Given the vendor walked away, what would the board want first from Larkspur?')).toBe('What would the board want first from Larkspur?');
  });

  test('"it" within the first four words refuses a trim; "it" later, "this" and a later "that" do not; "then" only as the last word', () => {
    expect(trimTaken('Given the show, how might it change the date at Larkspur?')).toBeNull();
    expect(trimTaken('Given the show, can Larkspur move it?')).toBe('Can Larkspur move it?');
    expect(trimTaken('Given the show, what would change the date if it slipped?')).toBe('What would change the date if it slipped?');
    expect(trimTaken('Given the show, what would change then for the people at Larkspur?')).toBe('What would change then for the people at Larkspur?');
    expect(trimTaken('Given the show, what would change for the people at Larkspur then?')).toBeNull();
    // A word that only holds a listed one is not it.
    expect(trimTaken('Given the show, who would breach this agreement at Larkspur?')).toBe('Who would breach this agreement at Larkspur?');
  });

  test('a question the model wrote with no premise is not touched, whatever words it holds', async () => {
    const q = 'Why would they accept those terms in the first place?';
    expect(stepProblems(situation, [points[0], at1(q)], 1)).toEqual([]);
    const { r, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
    expect(r.ok && r.value.scenario.points[1].question).toBe(q);
    expect(r.ok && r.value.fallbacks).toEqual([]);
    expect(attempts.some((a) => a.stem || a.trimmed)).toBe(false);
  });

  test('"that" within the first three words of a trim refuses it; "that", "this" and "it" later do not', () => {
    expect(trimTaken('Given the trade show, how might that change the date?')).toBeNull();
    expect(trimTaken('Given the trade show, could this deal be structured so that it holds?')).toBe('Could this deal be structured so that it holds?');
  });

  test.each([
    ['a premise followed by a hypothetical', 'Given the trade show, if it slips, who pays?'],
    ['a premise followed by a hypothetical with a date', 'Given the trade show, if the date slips, why the 15th?'],
    ['a trim at the wrong comma, with a question word after a later comma', 'Given that the CISO vetoes, which in practice means the board, who decides?'],
    ['a trim of fewer than four words', 'Given the show, who?'],
    ['a premise that holds a quotation', 'Given Ingrid\'s note "Fine, what matters", why the 15th?'],
    // Each of these would otherwise leave a question of four words or more.
    ['a premise followed by a longer hypothetical', 'Given the trade show, if it slips, who at Larkspur pays for the delay?'],
    ['a premise followed by a longer hypothetical with a date', 'Given the trade show, if the date slips, why does the 15th still matter?'],
    ['a premise whose quotation holds the comma it would be trimmed at', 'Given the note saying "Fine, what matters is the date" from Ingrid, could the 15th move?'],
  ])('not taken: %s', (_n, q) => {
    expect(trimPremise(q)).not.toBeNull();
    expect(trimTaken(q)).toBeNull();
  });

  test('a question with a hypothetical and no premise is not touched', async () => {
    const q = 'If the deadline slipped, why this date and not the next one?';
    expect(stepProblems(situation, [points[0], at1(q)], 1)).toEqual([]);
    const { r, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
    expect(r.ok && r.value.scenario.points[1].question).toBe(q);
    expect(r.ok && r.value.fallbacks).toEqual([]);
    expect(attempts.some((a) => a.stem || a.trimmed)).toBe(false);
  });

  test('a trim not taken goes on to the stem the model meant, and with none, to the re-ask', async () => {
    const meant = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1('Given the trade show, why would they take this date and not the next one?') }, ...good().slice(3)]);
    expect(meant.p.calls).toHaveLength(4);
    expect(meant.r.ok && meant.r.value.scenario.points[1].question).toBe(STEM);
    expect(meant.r.ok && meant.r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [PREMISE_SAYS], how: 'stem' }]);
    const none = await run([...good().slice(0, 2), ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: at1('Given the trade show, why would they pick the 15th?') })), good()[3]]);
    expect(none.p.calls).toHaveLength(6);
    expect(none.attempts.some((a) => a.stem || a.trimmed)).toBe(false);
    expect(none.r.ok && none.r.value.dropped.map((d) => d.target)).toEqual([plan.targets[1]]);
  });

  test('a premise question on a card that shows no stem is trimmed and kept, and what it failed is the plain line', async () => {
    const c = whyNowStems(['What would your advice be?']);
    expect(shownStems(c.habit('why-now'))).toEqual([]);
    const { r, p, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1('Given the trade show next month, why does the 15th matter?') }, ...good().slice(3)], plan, c);
    expect(p.calls).toHaveLength(4);
    expect(r.ok && r.value.scenario.points[1].question).toBe('Why does the 15th matter?');
    expect(point2(attempts)).toEqual([{ step: 'point', n: 2, ok: true, problems: [], trimmed: true, failed: [PREMISE_SAYS_PLAIN] }]);
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [PREMISE_SAYS_PLAIN], how: 'trimmed' }]);
  });

  test('a premise question is kept trimmed, in one call, and the attempt and the result say so with what it failed', async () => {
    const { r, p, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1('Given the trade show next month, why does the 15th matter?') }, ...good().slice(3)]);
    expect(p.calls).toHaveLength(4);
    expect(r.ok && r.value.scenario.points[1].question).toBe('Why does the 15th matter?');
    expect(point2(attempts)).toEqual([{ step: 'point', n: 2, ok: true, problems: [], trimmed: true, failed: [PREMISE_SAYS] }]);
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [PREMISE_SAYS], how: 'trimmed' }]);
  });

  test('a trimmed question that tells the learner a fact is not taken; with no stem it means, the point is asked for again', async () => {
    const told = "Given the trade show, who handles it when a spoilage claim would go to Larkspur's claims desk?";
    expect(stepProblems(situation, [{ ...clone(points[0]), question: trimPremise(told)! }], 0)).toEqual([expect.stringMatching(/^points\.0\.question: tells the learner the who fact/)]);
    const { r, p, attempts } = await run([good()[0], { purpose: 'generate_point', reply: { ...clone(points[0]), question: told } }, ...good().slice(1)]);
    expect(p.calls).toHaveLength(5);
    expect(r.ok && r.value.scenario.points[0].question).toBe(points[0].question);
    expect(attempts[1]).not.toHaveProperty('trimmed');
    expect(attempts[1]).not.toHaveProperty('stem');
    expect(r.ok && r.value.fallbacks).toEqual([]);
  });

  test('with no trim, the stem the model meant is put in: a premise with no comma', async () => {
    const q = 'Given the trade show why this date and not the next one?';
    expect(trimPremise(q)).toBeNull();
    expect(shownStems(content.habit('why-now'))).toContain(STEM);
    const { r, p, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
    expect(p.calls).toHaveLength(4);
    expect(r.ok && r.value.scenario.points[1].question).toBe(STEM);
    expect(point2(attempts)).toEqual([{ step: 'point', n: 2, ok: true, problems: [], stem: true, failed: [PREMISE_SAYS] }]);
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [PREMISE_SAYS], how: 'stem' }]);
  });

  test('a question whose finding is not the premise goes straight to the stem it means, never to a trim', async () => {
    const q = 'Thinking of your answer, why this date and not the next one?';
    const says = "is about an answer the learner has not given; a mentor's question asks them to think about the situation";
    const { r } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
    expect(r.ok && r.value.scenario.points[1].question).toBe(STEM);
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [says], how: 'stem' }]);
  });

  test("the stem meant: the share of the stem's words of four letters or more the question holds in order, at least 0.7, and no tie", () => {
    const stems = ['Why this date and not the next one?', 'What changes for us if it slips a week?'];
    expect(stemMeant('Why this date, not the next one?', stems)).toBe(stems[0]);
    // In another order the words do not count: "next" before "date" holds two of three in order.
    expect(stemMeant('Why the next one and not this date?', stems)).toBeNull();
    // Two of three, under 0.7.
    expect(stemMeant('Why this date at all?', stems)).toBeNull();
    // A premise is set aside before the match: "this" is in the premise alone, so two of three remain.
    expect(stemMeant('Given the date, why this date and not the next one?', stems)).toBe(stems[0]);
    expect(stemMeant('Given this, why date and not the next one?', stems)).toBeNull();
    // A question of more than twice the stem's words of four letters or more does not mean it, however much of it it holds.
    expect(stemMeant('Why do these indemnity caps differ from the sources of the audit rights, and who should disagree?', ['Why do these sources disagree?'])).toBeNull();
    expect(stemMeant('What does the vendor depend on, and what happens here if the other side leaves?', ['What depends on what here?'])).toBeNull();
    expect(stemMeant('Why do these sources disagree here?', ['Why do these sources disagree?'])).toBe('Why do these sources disagree?');
    // A word in another number is the same word.
    expect(stemMeant('What change for us if it slip a weeks?', stems)).toBe(stems[1]);
    // Two stems matched equally: none.
    expect(stemMeant('Why this date and not the next one?', [...stems, 'Why this date, not the next one?'])).toBeNull();
    // A stem longer than a question may be is never put in.
    const long = `Why this date and not the next one, ${'and so on, '.repeat(30)}too?`;
    expect(long.length).toBeGreaterThan(QUESTION_MAX);
    expect(stemMeant('Why this date and not the next one?', [long])).toBeNull();
    // It is the length alone: the same words within the cap are meant.
    expect(stemMeant('Why this date and not the next one?', [long.slice(0, 60).replace(/,\s*$/, '?')])).not.toBeNull();
  });

  test('a question that matches two stems equally is not replaced; it is asked for again and dropped as before', async () => {
    const c = whyNowStems([STEM, 'Why this date, not the next one?']);
    const q = 'Given the trade show why this date and not the next one?';
    const { r, p } = await run([...good().slice(0, 2), ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: at1(q) })), good()[3]], plan, c);
    expect(p.calls).toHaveLength(6);
    expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([plan.targets[1]]);
    expect(r.ok && r.value.fallbacks).toEqual([]);
  });

  test('a stem longer than the reply may hold for a question is not put in', async () => {
    const long = `Why this date and not the next one, ${'and so on, '.repeat(30)}too?`;
    const c = whyNowStems([long]);
    expect(shownStems(c.habit('why-now'))).toEqual([long]);
    const { r, p } = await run([...good().slice(0, 2), ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: at1('Given the trade show why this date and not the next one?') })), good()[3]], plan, c);
    expect(p.calls).toHaveLength(6);
    expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([plan.targets[1]]);
  });

  test('a stem that adds a finding of its own is not put in: the stem a second point means is the first point\'s question', async () => {
    const two: GeneratePlan = {
      ...plan,
      targets: [{ habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.fresh }, { habit: 'why-now', criterion: 'cost-of-moving', reason: REASON.linked }],
      lenses: ['stakes', 'assumptions'], anchor: 'why-now', topics: [],
    };
    const second: WrittenPoint = {
      question: 'Considering the show why this date and not the next one?',
      key: { label: 'Priced what a week of delay costs', text: 'A week of delay costs something specific, and how much decides how hard to hold the date.' },
      second: { label: 'Weighed the delay against the risk', text: 'An uncapped term may cost more than a late signature does.' },
      reveal: 'A date is worth what slipping it costs, and here a week costs less than the risk.',
    };
    const { r, p } = await run([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: at1('Given the trade show why this date and not the next one?') },
      { purpose: 'generate_point', reply: second },
      { purpose: 'generate_point', reply: second },
      { purpose: 'generate_point', reply: { ...second, question: 'What does a week of delay cost us here?' } },
    ], two);
    expect(p.calls).toHaveLength(5);
    // The re-ask is told what its own question failed, not what the stem would have.
    expect(p.calls[3].user).toContain(`${REASK_HEAD}\n- the question: ${PREMISE_SAYS}`);
    expect(p.calls[3].user).not.toContain("repeats an earlier point's question");
    expect(r.ok && r.value.scenario.points.map((x) => x.question)).toEqual([STEM, 'What does a week of delay cost us here?']);
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 0, habit: 'why-now', failed: [PREMISE_SAYS], how: 'stem' }]);
  });

  test('with no trim and no stem meant, the card is asked for again with its feedback and the point dropped, as before', async () => {
    const q = 'Given the trade show why the 15th?';
    expect(stemMeant(q, shownStems(content.habit('why-now')))).toBeNull();
    const { r, p, attempts } = await run([...good().slice(0, 2), ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: at1(q) })), good()[3]]);
    expect(p.calls).toHaveLength(6);
    expect(p.calls[3].user).toContain(`${REASK_HEAD}\n- the question: ${PREMISE_SAYS}`);
    expect(attempts.some((a) => a.stem || a.trimmed)).toBe(false);
    expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([plan.targets[1]]);
    expect(r.ok && r.value.fallbacks).toEqual([]);
  });

  test('a premise question and a bad notice: the re-ask names only the notice, and a second trimmed reply is kept', async () => {
    const { r, p, attempts } = await run([
      ...good().slice(0, 2),
      { purpose: 'generate_point', reply: withNotice(at1('Given the trade show, why does the 15th matter?')) },
      { purpose: 'generate_point', reply: at1('Given the show, why does the 15th matter?') },
      good()[3],
    ]);
    expect(p.calls).toHaveLength(5);
    // The point shown is the one the device trimmed, so the model is not asked to fix what the device already fixed.
    expect(p.calls[3].user).toBe(`${p.calls[2].user}\n\nRECENT CONVERSATION\n${SHOWN_LEAD}\n${shownPoint(withNotice(at1('Why does the 15th matter?')))}\n${REASK_HEAD}\n- the second notice's text: ${ABOUT}`);
    expect(r.ok && r.value.scenario.points[1].question).toBe('Why does the 15th matter?');
    expect(point2(attempts)).toEqual([
      { step: 'point', n: 2, ok: false, problems: [`points.1.notices.1.text: ${ABOUT}`], trimmed: true, failed: [PREMISE_SAYS] },
      { step: 'point', n: 2, ok: true, problems: [], trimmed: true, failed: [PREMISE_SAYS], shown: true },
    ]);
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [PREMISE_SAYS], how: 'trimmed' }]);
  });

  test("a repaired question whose notice is re-asked, then a clean reply: the model's own question is kept and no fallback is recorded", async () => {
    const { r, p, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: withNotice(at1('Given the trade show, why does the 15th matter?')) }, ...good().slice(2)]);
    expect(p.calls).toHaveLength(5);
    expect(r.ok && r.value.scenario.points[1].question).toBe(points[1].question);
    expect(point2(attempts).map((a) => [a.ok, a.trimmed])).toEqual([[false, true], [true, undefined]]);
    expect(r.ok && r.value.fallbacks).toEqual([]);
  });

  test('a dropped point still records, on each attempt, what the question put right had failed', async () => {
    const { r, attempts } = await run([...good().slice(0, 2), ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: withNotice(at1('Given the trade show, why does the 15th matter?')) })), good()[3]]);
    expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([plan.targets[1]]);
    expect(point2(attempts).map((a) => [a.trimmed, a.failed])).toEqual(Array.from({ length: 3 }, () => [true, [PREMISE_SAYS]]));
    expect(r.ok && r.value.fallbacks).toEqual([]);
  });

  test('a clean question is never touched: the fixture runs keep every question the model wrote', async () => {
    const all = await run(good());
    expect(all.r.ok && all.r.value.scenario.points.map((x) => x.question)).toEqual(points.map((x) => x.question));
    expect(all.r.ok && all.r.value.fallbacks).toEqual([]);
    expect(all.attempts.some((a) => a.stem || a.trimmed || a.failed)).toBe(false);
    // A point refused for a notice alone keeps its own question through the re-ask, though it would trim and match.
    const reply = withNotice(at1('Why this date and not the next one, given the show?'));
    const notice = await run([...good().slice(0, 2), { purpose: 'generate_point', reply }, ...good().slice(2)]);
    expect(notice.p.calls).toHaveLength(5);
    expect(notice.attempts.some((a) => a.stem || a.trimmed)).toBe(false);
    expect(notice.r.ok && notice.r.value.fallbacks).toEqual([]);
  });

  test('the fallback names its point among the kept points, after an earlier point was dropped', async () => {
    const { r } = await run([
      good()[0],
      ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: badPoint(0) })),
      { purpose: 'generate_point', reply: at1('Given the trade show, why does the 15th matter?') },
      good()[3],
    ], { ...plan, anchor: plan.targets[2].habit });
    expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([plan.targets[0]]);
    expect(r.ok && r.value.fallbacks).toEqual([{ point: 0, habit: 'why-now', failed: [PREMISE_SAYS], how: 'trimmed' }]);
    expect(r.ok && r.value.scenario.points[0].question).toBe('Why does the 15th matter?');
  });
});

describe("a party's name written two ways", () => {
  const SAYS = "writes a party's name two ways; write each name the same way every time";

  test('the finding says what to fix and quotes nothing the reply wrote', () => {
    const s = { ...clone(situation), brief: `${situation.brief} AegisFlow supplies alerts, and the alerts carry Aeg's mark.` };
    const name = situationFindings(s, plan, content, ID).filter((f) => f.says === SAYS);
    expect(name).toEqual([{ path: 'brief', problem: 'brief: writes "Aeg", a second form of "AegisFlow"; write each name the same way every time', says: SAYS }]);
    expect(feedback(name)).toBe(`${FEEDBACK_HEAD}\n- the brief: ${SAYS}`);
  });

  test.each([
    ['"IoT" beside "IoTFlow": a standard the list holds, of mixed case', ' IoTFlow sells the sensors, and each sensor speaks IoT protocols.', null],
    ['"SaaS" beside "SaaSFlow": a standard the list holds, of mixed case', ' SaaSFlow hosts the tool, and the tool is sold as SaaS to buyers.', null],
    ['"AEG" beside "AegisFlow": a word written entirely in capitals', ' AegisFlow supplies alerts, and the alerts carry the AEG mark.', null],
    ['"Aeg" beside "AegisFlow"', ' AegisFlow supplies alerts, and the alerts carry the Aeg mark.', 'brief: writes "Aeg", a second form of "AegisFlow"; write each name the same way every time'],
    ['"LumallyConnect" beside "LuminaConnect"', ' LuminaConnect resells the feed, and the feed reaches LumallyConnect buyers.', 'brief: writes "LumallyConnect", a second form of "LuminaConnect"; write each name the same way every time'],
  ])('an acronym is not a second form of a name: %s', (_row, added, refused) => {
    const s = { ...clone(situation), brief: `${situation.brief}${added}` };
    const name = situationFindings(s, plan, content, ID).filter((f) => f.says === SAYS).map((f) => f.problem);
    expect(name).toEqual(refused === null ? [] : [refused]);
  });
});

describe('the trigger line is chosen by its mark, where the data marks one', () => {
  const base = habitCard({ id: 'plain', words: ['alpha', 'beta'] });
  const one: GeneratePlan = { ...plan, targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits }], topics: [], lenses: ['depth'], anchor: 'plain' };
  const LINES = ['Alpha deals near a deadline', 'Beta deals with a new partner', 'Gamma deals after a launch', 'Delta deals before a renewal'];
  const REFUSED = 'You need to sign by Friday';
  const MIXED_OBS: TriggerMark = { kind: 'observable', mixed: true };
  const CLEAN_OBS: TriggerMark = { kind: 'observable', mixed: false };
  const CLEAN_DIAG: TriggerMark = { kind: 'diagnostic', mixed: false };
  const ids = Array.from({ length: 200 }, (_, i) => `g-mark-${i}`);
  const card = (lines: string[]) => stubContent([{ ...base, when_to_use: lines }]);
  const marked = (lines: string[], marks: (TriggerMark | null)[]) => loadContent(stubRaw([{ ...base, when_to_use: lines }]), { marks: { plain: marks } });
  const chosen = (c: Content, marks?: (TriggerMark | null)[]) => ids.map((id) => anchorLine(one, c, id, marks));

  test('of [mixed observable, clean observable, clean diagnostic, unmarked], over 200 ids only the clean observable line is chosen', () => {
    const marks = [MIXED_OBS, CLEAN_OBS, CLEAN_DIAG, null];
    expect(new Set(chosen(card(LINES), marks))).toEqual(new Set([LINES[1]]));
    // The same, the marks read from the content.
    expect(new Set(chosen(marked(LINES, marks)))).toEqual(new Set([LINES[1]]));
    expect(anchorChoice(one, marked(LINES, marks), ID)).toEqual({ line: LINES[1], kind: 'observable', mixed: false, chosenBy: 'mark' });
    // Without the marks, the hash ranges over all four.
    expect(new Set(chosen(card(LINES)))).toEqual(new Set(LINES));
  });

  test('with the clean observable line one the brief\'s rules refuse, only the clean diagnostic line is chosen', () => {
    const lines = [LINES[0], REFUSED, LINES[2], LINES[3]];
    expect(briefOnItsFace(REFUSED, 'brief').length).toBeGreaterThan(0);
    expect(new Set(chosen(card(lines), [MIXED_OBS, CLEAN_OBS, CLEAN_DIAG, null]))).toEqual(new Set([LINES[2]]));
    expect(anchorChoice(one, card(lines), ID, [MIXED_OBS, CLEAN_OBS, CLEAN_DIAG, null])).toEqual({ line: LINES[2], kind: 'diagnostic', mixed: false, chosenBy: 'mark' });
    // Every line refused but the mixed one: that one, though mixed (a refused line is never chosen).
    expect(new Set(chosen(card([LINES[0], REFUSED, ` ${REFUSED}`]), [MIXED_OBS, CLEAN_OBS, CLEAN_DIAG]))).toEqual(new Set([LINES[0]]));
  });

  test('with only mixed, unmarked and half-marked lines, the choice over 200 ids is exactly today\'s', () => {
    const marks: (TriggerMark | null)[] = [MIXED_OBS, { kind: 'diagnostic', mixed: true }, null, { kind: 'observable' }];
    const today = chosen(card(LINES));
    expect(chosen(card(LINES), marks)).toEqual(today);
    expect(chosen(marked(LINES, marks))).toEqual(today);
    expect(new Set(today)).toEqual(new Set(LINES));
    for (const id of ids.slice(0, 20)) expect(anchorChoice(one, marked(LINES, marks), id)!.chosenBy).toBe('hash');
    // Each choice records the mark of the line it gave.
    for (const id of ids.slice(0, 40)) {
      const c = anchorChoice(one, card(LINES), id, marks)!;
      const m = marks[LINES.indexOf(c.line)];
      expect([c.kind, c.mixed]).toEqual([m?.kind ?? null, m?.mixed ?? null]);
    }
  });

  test('two clean observable lines are both chosen across 200 ids: the hash still varies them', () => {
    const marks = [CLEAN_OBS, MIXED_OBS, CLEAN_OBS, CLEAN_DIAG];
    const got = chosen(card(LINES), marks);
    expect(new Set(got)).toEqual(new Set([LINES[0], LINES[2]]));
    expect(got.filter((l) => l === LINES[0]).length).toBeGreaterThan(50);
    expect(got.filter((l) => l === LINES[2]).length).toBeGreaterThan(50);
    // Every line clean observable: the marks narrow nothing, and the choice is the hash's over all of them.
    const all = [CLEAN_OBS, CLEAN_OBS, CLEAN_OBS, CLEAN_OBS];
    expect(chosen(card(LINES), all)).toEqual(chosen(card(LINES)));
    expect(anchorChoice(one, card(LINES), ID, all)!.chosenBy).toBe('hash');
  });

  test('a line not mixed whose kind the readers did not agree on comes after the clean observable and diagnostic lines, and before every other', () => {
    const ONE_THING: TriggerMark = { mixed: false };
    // Ruling T35-a: [{ mixed: false }, { kind: 'observable', mixed: true }] always gives the first line.
    const two = [LINES[0], LINES[1]];
    expect(new Set(chosen(card(two), [ONE_THING, MIXED_OBS]))).toEqual(new Set([LINES[0]]));
    expect(anchorChoice(one, marked(two, [ONE_THING, MIXED_OBS]), ID)).toEqual({ line: LINES[0], kind: null, mixed: false, chosenBy: 'mark' });
    // Over 200 ids, among [one thing, mixed observable, unmarked, half-marked]: only the one-thing line.
    expect(new Set(chosen(card(LINES), [MIXED_OBS, ONE_THING, null, { kind: 'observable' }]))).toEqual(new Set([LINES[1]]));
    // A clean diagnostic or observable line still comes first.
    expect(new Set(chosen(card(LINES), [ONE_THING, CLEAN_DIAG, null, MIXED_OBS]))).toEqual(new Set([LINES[1]]));
    expect(new Set(chosen(card(LINES), [ONE_THING, CLEAN_DIAG, CLEAN_OBS, MIXED_OBS]))).toEqual(new Set([LINES[2]]));
    // Two such lines: the hash varies them.
    const got = chosen(card(LINES), [ONE_THING, MIXED_OBS, ONE_THING, null]);
    expect(new Set(got)).toEqual(new Set([LINES[0], LINES[2]]));
  });

  test('a clean diagnostic line is chosen over mixed and unmarked ones, never a mixed one', () => {
    const got = chosen(card(LINES), [MIXED_OBS, null, CLEAN_DIAG, { kind: 'diagnostic', mixed: true }]);
    expect(new Set(got)).toEqual(new Set([LINES[2]]));
  });

  test('marks for a card that is not the anchor are never consulted', async () => {
    const other = habitCard({ id: 'other', words: ['gamma', 'delta'] });
    const raw = stubRaw([{ ...base, when_to_use: LINES }, { ...other, when_to_use: ['Omega deals'] }]);
    const two: GeneratePlan = { ...one, targets: [...one.targets, { habit: 'other', criterion: 'c1', reason: REASON.fits }], lenses: ['depth', 'stakes'] };
    const plainOnly = loadContent(raw);
    const otherMarked = loadContent(raw, { marks: { other: [CLEAN_OBS] } });
    expect(ids.map((id) => anchorLine(two, otherMarked, id))).toEqual(ids.map((id) => anchorLine(two, plainOnly, id)));
    expect(situationPrompt(two, otherMarked, ID)).toEqual(situationPrompt(two, plainOnly, ID));
    // Every read of the marks, by the prompt, the checks and the generator, is of the anchor's card.
    const asked: string[] = [];
    const watched: Content = { ...otherMarked, triggerMarks: (id) => (asked.push(id), otherMarked.triggerMarks!(id)) };
    situationPrompt(two, watched, ID);
    situationProblems(situation, two, watched, ID);
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }, { purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
    await generateScenario(p, two, watched, ID);
    expect(asked.length).toBeGreaterThan(2);
    expect(new Set(asked)).toEqual(new Set(['plain']));
  });

  test('a list of marks that is not one per line is not used', () => {
    expect(chosen(card(LINES), [CLEAN_OBS, null, null])).toEqual(chosen(card(LINES)));
    expect(chosen(marked(LINES, [CLEAN_OBS]))).toEqual(chosen(card(LINES)));
  });

  test('the result records the line the situation was built on and its kind; a scenario written with no marks records the hash', async () => {
    const run = async (c: Content) => {
      const p = new ScriptedProvider(good());
      const r = await generateScenario(p, plan, c, ID);
      return { r, p };
    };
    const bare = await run(content);
    expect(bare.r.ok && bare.r.value.anchor).toEqual({ line: LINE, kind: null, mixed: null, chosenBy: 'hash' });
    const lines = content.habit(plan.anchor).when_to_use;
    const at = lines.indexOf(LINE);
    const marks = lines.map((_, i) => (i === at ? CLEAN_OBS : MIXED_OBS));
    const withMarks = await run(loadContent(rawTestContent(), { marks: { [plan.anchor]: marks } }));
    expect(withMarks.r.ok && withMarks.r.value.anchor).toEqual({ line: LINE, kind: 'observable', mixed: false, chosenBy: 'mark' });
    // The scenario stored is the same shape, and the same, either way: the record is not part of it.
    expect(withMarks.r.ok && withMarks.r.value.scenario).toEqual(bare.r.ok && bare.r.value.scenario);
    expect(withMarks.p.calls[0].user).toBe(bare.p.calls[0].user);
  });
});

describe('a re-ask shows the model its own refused reply', () => {
  /** The situation reply with a name in its ask that the brief and the facts never use. */
  const naming = (word: string): SituationReply => ({ ...clone(reply), ask: { text: `${reply.ask.text} Please loop in ${word} as well.` } });
  /** The same reply, put right: the brief now says what the name is. */
  const explained = (word: string): SituationReply => ({ ...naming(word), brief: `${reply.brief} ${word} hosts Larkspur's routing service.` });
  const run = async (script: ScriptEntry[]) => {
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider(script);
    const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
    return { r, p, attempts };
  };
  const SITUATION_ROOM = roomOf('conversation', ['point', 'answer']);
  const POINT_ROOM = roomOf('conversation');
  const occurrences = (text: string, part: string) => text.split(part).length - 1;
  /** A text of `n` characters, of short plain words. */
  const words = (n: number) => 'plain words here and '.repeat(Math.ceil(n / 21) + 1).slice(0, n).trim().padEnd(n, 's');

  test('the reply is shown as parsed, its fields in the order the prompt names them', () => {
    const shown = shownSituation(SituationSchema.parse({ ...clone(reply), extra: 1 }));
    expect(shown).not.toContain('\n');
    const back = JSON.parse(shown);
    expect(Object.keys(back)).toEqual(['company', 'counterparty', 'sizing', 'ask', 'brief', 'facts', 'most', 'advise', 'variant']);
    expect(Object.keys(back.sizing)).toEqual(['stakes', 'complexity', 'reversibility', 'time']);
    expect(Object.keys(back.ask)).toEqual(['text']);
    expect(Object.keys(back.facts)).toEqual(['who', 'what', 'when', 'where', 'why', 'how']);
    for (const w of WORDS) expect(Object.keys(back.facts[w])).toEqual(['question', 'text', 'matters', 'why', 'who_knows']);
    expect(Object.keys(back.advise)).toEqual(['audience', 'good_points']);
    expect(Object.keys(back.variant)).toEqual(['changed_fact', 'still_holds', 'why']);
    expect(back).toEqual(SituationSchema.parse(reply));
    // Written in another key order, the same reply is shown the same.
    const reversed = Object.fromEntries(Object.entries(SituationSchema.parse(reply)).reverse()) as SituationReply;
    expect(shownSituation(reversed)).toBe(shown);
    const point = shownPoint({ reveal: points[0].reveal, third: points[0].third, second: points[0].second, key: points[0].key, question: points[0].question });
    expect(Object.keys(JSON.parse(point))).toEqual(['question', 'key', 'second', 'third', 'reveal']);
    expect(Object.keys(JSON.parse(point).key)).toEqual(['label', 'text']);
    const { third: _t, ...noThird } = points[1];
    expect(Object.keys(JSON.parse(shownPoint(noThird)))).toEqual(['question', 'key', 'second', 'reveal']);
  });

  test('a situation refused for a name only its ask uses: the re-ask holds the reply and the line naming it, and the reply put right is kept', async () => {
    expect(situationProblems(situationFrom(naming('AzureGov'), colleague, DEAL).situation, plan, content, ID)).toEqual([`ask.text: ${strayNameSays('AzureGov')}`]);
    expect(situationProblems(situationFrom(explained('AzureGov'), colleague, DEAL).situation, plan, content, ID)).toEqual([]);
    const { r, p, attempts } = await run([{ purpose: 'generate_scenario', reply: naming('AzureGov') }, { purpose: 'generate_scenario', reply: explained('AzureGov') }, ...good().slice(1)]);
    const [first, second] = p.calls;
    expect(first.user).toBe(situationPrompt(plan, content, ID).user);
    expect(second.system).toBe(first.system);
    expect(second.user).toBe([
      first.user, '', 'RECENT CONVERSATION', SHOWN_LEAD, shownSituation(SituationSchema.parse(naming('AzureGov'))), REASK_HEAD,
      `- the ask's text: ${strayNameSays('AzureGov')}`,
    ].join('\n'));
    expect(second.user).toContain(JSON.stringify(naming('AzureGov').ask.text));
    expect(second.user).not.toContain(FEEDBACK_HEAD);
    expect(r.ok && r.value.scenario.brief).toContain('AzureGov hosts');
    expect(attempts.filter((a) => a.step === 'situation').map((a) => a.shown)).toEqual([undefined, true]);
  });

  test('the third ask shows the second reply, not the first, and no re-ask holds a reply twice', async () => {
    const replies = ['AzureGov', 'Stratos', 'NexGen'].map(naming);
    const { r, p } = await run(replies.map((reply): ScriptEntry => ({ purpose: 'generate_scenario', reply })));
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect(p.calls).toHaveLength(3);
    const shown = replies.map((x) => shownSituation(SituationSchema.parse(x)));
    expect(occurrences(p.calls[1].user, shown[0])).toBe(1);
    expect(occurrences(p.calls[2].user, shown[1])).toBe(1);
    expect(p.calls[2].user).not.toContain(shown[0]);
    expect(p.calls[2].user).not.toContain('AzureGov');
    expect(p.calls[2].user).toContain(`- the ask's text: ${strayNameSays('Stratos')}`);
    for (const c of p.calls.slice(1)) expect(occurrences(c.user, SHOWN_LEAD)).toBe(1);
  });

  test('a question refused for a notice: the re-ask shows the point, with the question the device trimmed in place of the one written', async () => {
    const at1 = (question: string): WrittenPoint => ({ ...clone(points[1]), question });
    const bad = { ...at1('Given the trade show, why does the 15th matter?'), second: { ...points[1].second, text: 'The learner ties the 15th to the trade show.' } };
    const { p, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: bad }, { purpose: 'generate_point', reply: at1('Why does the 15th matter?') }, good()[3]]);
    const asked = p.calls[3].user;
    expect(asked).toBe([
      p.calls[2].user, '', 'RECENT CONVERSATION', SHOWN_LEAD, shownPoint({ ...bad, question: 'Why does the 15th matter?' }), REASK_HEAD,
      "- the second notice's text: is about the learner; a notice states the specific in this situation",
    ].join('\n'));
    expect(asked).not.toContain('Given the trade show');
    expect(attempts.filter((a) => a.n === 2).map((a) => a.shown)).toEqual([undefined, true]);
  });

  test('a question the device could not put right is shown as written', async () => {
    const q = 'Given the trade show why the 15th?';
    const at1 = { ...clone(points[1]), question: q };
    const { p } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1 }, { purpose: 'generate_point', reply: points[1] }, good()[3]]);
    expect(p.calls[3].user).toContain(`${SHOWN_LEAD}\n${shownPoint(at1)}\n${REASK_HEAD}\n- the question: ${PREMISE_SAYS}`);
  });

  test('a reply that could not be parsed has nothing to show: it is asked for again as it was asked, marked resent and not shown', async () => {
    const { p, attempts } = await run([{ purpose: 'generate_scenario', reply: { title: 1 } }, ...good()]);
    expect(p.calls[1].user).toBe(p.calls[0].user);
    expect(attempts.slice(0, 2).map(({ shown, resent }) => ({ shown, resent }))).toEqual([{}, { resent: true }].map((x) => ({ shown: undefined, resent: undefined, ...x })));
  });

  test('a refused reply gives a re-ask shown and not resent; an unusable reply after it gives a third ask shown and resent; a truncated one too', async () => {
    const { p, attempts } = await run([
      { purpose: 'generate_scenario', reply: naming('AzureGov') },
      { purpose: 'generate_scenario', reply: { title: 1 } },
      { purpose: 'generate_scenario', reply: { fail: 'truncated' } },
      { purpose: 'generate_scenario', reply: explained('AzureGov') },
      ...good().slice(1),
    ]);
    const flags = attempts.filter((a) => a.step === 'situation').map(({ shown, resent }) => ({ shown, resent }));
    expect(flags).toEqual([
      { shown: undefined, resent: undefined },
      { shown: true, resent: undefined },
      { shown: true, resent: true },
      { shown: true, resent: true },
    ]);
    expect(p.calls[2].user).toBe(p.calls[1].user);
    expect(p.calls[3]).toMatchObject({ user: p.calls[1].user, afterTruncation: true });
    // A first showing is shown and not resent: one here.
    expect(attempts.filter((a) => a.shown && !a.resent)).toHaveLength(1);
  });

  describe('room', () => {
    const five: Finding[] = Array.from({ length: 5 }, (_, i) => ({ path: 'brief', problem: `brief: ${i}`, says: `${i} ${'word '.repeat(60)}` }));
    /** A situation reply padded to `n` characters as shown, in its brief and its facts' whys. */
    const sized = (n: number): SituationReply => {
      const r = SituationSchema.parse(clone(reply));
      // Grown a field at a time, each to at most its schema maximum, until the shown reply is n characters.
      const fields: [() => string, (v: string) => void, number][] = [
        [() => r.brief, (v) => void (r.brief = v), 900],
        ...WORDS.map((w): [() => string, (v: string) => void, number] => [() => r.facts[w].why, (v) => void (r.facts[w].why = v), 300]),
      ];
      for (const [get, set, max] of fields) {
        for (let k = 0; k < 3; k++) {
          const need = n - shownSituation(r).length;
          if (need === 0) return r;
          set(words(Math.max(1, Math.min(max, get().length + need))));
        }
      }
      if (shownSituation(r).length !== n) throw new Error(`the reply cannot reach ${n}`);
      return r;
    };

    test('a situation reply of about 4,000 characters, the largest recorded, is shown beside five feedback lines', () => {
      const r = sized(4030);
      expect(shownSituation(r).length).toBe(4030);
      const out = reaskText(five, shownSituation(r), SITUATION_ROOM)!;
      expect(out.shown).toBe(true);
      expect(out.text.split('\n')).toHaveLength(8);
      expect(out.text).toBe([SHOWN_LEAD, shownSituation(r), REASK_HEAD, ...feedback(five)!.split('\n').slice(1)].join('\n'));
      expect(out.text.length).toBeLessThanOrEqual(SITUATION_ROOM);
      // The same reply does not fit the conversation slot's own room.
      expect(reaskText(five, shownSituation(r), POINT_ROOM)).toEqual({ text: feedback(five), shown: false });
    });

    test('at the edge of the room: a block of exactly the room is shown, one character over falls back to the feedback alone', () => {
      const lines = feedback(five)!.split('\n').slice(1);
      const fixed = [SHOWN_LEAD, REASK_HEAD, ...lines].join('\n').length + 1;
      const exact = 'x'.repeat(POINT_ROOM - fixed);
      expect(reaskText(five, exact, POINT_ROOM)).toEqual({ text: [SHOWN_LEAD, exact, REASK_HEAD, ...lines].join('\n'), shown: true });
      expect(reaskText(five, `${exact}x`, POINT_ROOM)).toEqual({ text: feedback(five), shown: false });
      // Nothing the model can act on: nothing to send, shown or not.
      expect(reaskText([{ path: 'points.0', problem: 'x', says: null }], exact, POINT_ROOM)).toBeNull();
    });

    test('a situation reply at the schema\'s maximum lengths falls back to the feedback alone, in the step as in the function', async () => {
      const max = maxSituation();
      expect(SituationSchema.safeParse(max).success).toBe(true);
      expect(shownSituation(SituationSchema.parse(max)).length).toBeGreaterThan(SITUATION_ROOM);
      const { p, attempts } = await run([{ purpose: 'generate_scenario', reply: max }, ...good()]);
      const tail = p.calls[1].user.slice(p.calls[0].user.length);
      expect(tail.startsWith(`\n\nRECENT CONVERSATION\n${FEEDBACK_HEAD}\n- `)).toBe(true);
      expect(tail).not.toContain(SHOWN_LEAD);
      // The fallback quotes no word of the reply: its brief ends in a real company's name, and the re-ask never says it.
      expect(max.brief).toMatch(/Microsoft\.$/);
      expect(tail).not.toMatch(/microsoft/i);
      expect(attempts.map((a) => a.shown)).not.toContain(true);
    });

    test('a point reply at the schema\'s maximum lengths does not fit the conversation slot\'s own room, and falls back', () => {
      const shown = shownPoint(maxPoint());
      expect(WrittenPointSchema.safeParse(maxPoint()).success).toBe(true);
      expect(shown.length).toBeGreaterThan(POINT_ROOM);
      expect(reaskText(five.slice(0, 1), shown, POINT_ROOM)!.shown).toBe(false);
    });

    test('property: for any reply the schema accepts and any feedback, a re-ask is the reply whole or the feedback alone, within the room, and never longer than the six slots and their headings', async () => {
      const all = (Object.keys(SLOTS) as (keyof typeof SLOTS)[]).reduce((n, s) => n + roomOf(s), 0);
      const HEADINGS = ['SCENARIO', 'POINT', 'RECENT CONVERSATION', 'LEARNER'].reduce((n, h) => n + h.length + 1, 0) + 3 * 2 + 2;
      let checked = 0;
      for (const f of [0, 0.25, 0.5, 0.7, 0.85, 1]) {
        const s = scaled(maxSituation(), f);
        const sp = await run([{ purpose: 'generate_scenario', reply: s }, ...good()]);
        const pt = scaled(maxPoint(), f);
        const pp = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: pt }, ...good().slice(2)]);
        for (const [calls, room, i] of [[sp.p.calls, SITUATION_ROOM, 1], [pp.p.calls, POINT_ROOM, 3]] as const) {
          const re = calls[i];
          expect(re.system.length + re.user.length).toBeLessThanOrEqual(all + HEADINGS);
          const said = re.user.slice(calls[i - 1].user.length);
          if (said === '') continue; // nothing to say: asked as it was asked
          const block = said.replace(/^\n\nRECENT CONVERSATION\n/, '');
          expect(block.length).toBeLessThanOrEqual(room);
          if (block.startsWith(SHOWN_LEAD)) {
            const shownLine = block.split('\n')[1];
            expect(() => JSON.parse(shownLine)).not.toThrow();
            expect(block.split('\n')[2]).toBe(REASK_HEAD);
          } else {
            expect(block.startsWith(`${FEEDBACK_HEAD}\n- `)).toBe(true);
          }
          checked++;
        }
      }
      expect(checked).toBeGreaterThanOrEqual(10);
    });
  });

  /** A brief or a notice of `n` characters the device refuses: one names a real company, the other is about the learner. */
  const refusedBrief = (n: number) => `${words(n - 11)} Microsoft.`;
  const refusedNotice = (n: number) => `The learner ${words(n - 12)}`;
  /** A reply with every text at its schema maximum, of plain words, and one the device refuses. */
  function maxSituation(): SituationReply {
    const fact = { question: words(200), text: words(300), matters: true, why: words(300), who_knows: words(120) };
    return {
      company: words(900), counterparty: words(900), sizing: { stakes: 3, complexity: 3, reversibility: 3, time: 3 }, ask: { text: words(440) }, brief: refusedBrief(900),
      facts: Object.fromEntries(WORDS.map((w) => [w, { ...fact }])) as SituationReply['facts'], most: 'what',
      advise: { audience: words(200), good_points: Array.from({ length: 4 }, () => words(200)) },
      variant: { changed_fact: words(300), still_holds: true, why: words(600) },
    };
  }
  function maxPoint(): WrittenPoint {
    const n = { label: words(80), text: words(300) };
    return { question: `${words(298)}?`, key: { ...n }, second: { label: words(79), text: refusedNotice(300) }, third: { ...n }, reveal: words(900) };
  }
  /** Every text of a reply cut to a share of its length, at least a few words; a refused text stays refused. */
  function scaled<T>(x: T, f: number): T {
    if (typeof x === 'string') {
      const n = Math.max(25, Math.round(x.length * f));
      return (x.endsWith('Microsoft.') ? refusedBrief(n) : x.startsWith('The learner') ? refusedNotice(n) : words(n)) as T;
    }
    if (Array.isArray(x)) return x.map((v) => scaled(v, f)) as T;
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'most' ? v : scaled(v, f)])) as T;
    return x;
  }
});

describe('a place or a nationality in a specific is not something the situation does not mention', () => {
  test('"an American subsidiary" passes when the situation never says American; an invented company in the same place is still refused', () => {
    expect(JSON.stringify(situation)).not.toMatch(/americ/i);
    const at = (text: string) => {
      const pts = clone(points);
      pts[0].second.text = text;
      return stepFindings(situation, pts, 0).map((f) => f.problem);
    };
    expect(at("The claims would land on Tidewell's American subsidiary, not on Tidewell.")).toEqual([]);
    expect(at("The claims would land on Tidewell's Quillmoor subsidiary, not on Tidewell.")).toEqual([
      'points.0.notices.1.text: relies on "Quillmoor", which the situation does not mention',
    ]);
    // A place of more than one word is a place too.
    expect(at("The claims would land on Tidewell's United Kingdom subsidiary, not on Tidewell.")).toEqual([]);
  });
});

describe('a question about an answer not yet given is refused only where it speaks of what the learner said or did earlier', () => {
  const refused = [
    'How would your advice change if the lender had three years of cash?',
    'How would your advice on the escrow terms change if the lender had three years of cash?',
    'How would your recommendation on the escrow change if the lender were smaller?',
    'Would you change your advice if the buyer pushed back?',
    'Would you revise your proposal if the lender walked?',
    'What did you say about the escrow, and was it enough?',
    'Why did you propose a longer term, and who gains from it?',
    'What you advised earlier, does it still hold?',
    'Given your earlier answer, what does the lender hear?',
    'Given your advice, what would the buyer need to say yes?',
    'Where does your answer leave the lender exposed?',
    'What does your answer take for granted?',
    'Did you ask the buyer about the escrow?',
    'Have you weighed the escrow against the term?',
    'Do you think you know who pays?',
  ];
  const passes = [
    // an answer someone in the deal needs or gave
    'What does each team need first from the answer?',
    'Who needs the answer to what question first?',
    "What answer does the lender's counsel need before Friday?",
    "What would the lender's answer to that change about the offer?",
    "The buyer's answer is the only thing missing: who decides it?",
    'Who bears it if the vendor balks at the response that goes into the renewal?',
    'The request assumes extensions are the answer: what is the renewal meant to achieve?',
    // the learner's answer-to-be, only awaited or acted on
    'What does your answer need to make happen, and who has to take it in?',
    'Who needs your answer first, and what would they need in hand?',
    'Once the buyer reads your answer, what has to be different?',
    'What happens after each of them reacts to your advice?',
    'Which of those assumptions would change your advice if they turned out to be false?',
    'If the buyer takes your advice, who else has to move?',
    'What would the lender need from your advice to say yes?',
    // a speech verb that restates a wish ("you said you want a read") is no answer of the learner's
    'You said you want a read on the escrow: which parts would be hardest to undo?',
    // other second-person questions that are not about an answer given
    'Which of the unknowns here could you actually settle by Wednesday?',
    'What do you know about the facts the lender has not shared?',
    'Who do you think decides this?',
  ];
  test.each(refused)('refused: %s', (q) => expect(ABOUT_AN_ANSWER.test(q)).toBe(true));
  test.each(passes)('not refused: %s', (q) => expect(ABOUT_AN_ANSWER.test(q)).toBe(false));

  test('"before you <a forming verb> your advice" speaks of something not yet given and passes: a closed list, each verb in its base form (Task 59)', () => {
    const FORMING = ['shape', 'give', 'frame', 'write', 'settle', 'form', 'send', 'draft', 'offer', 'finalize', 'finalise', 'make', 'decide', 'prepare', 'put together', 'set out', 'deliver'];
    for (const v of FORMING) {
      expect(ABOUT_AN_ANSWER.test(`Before you ${v} your advice to the vendor, which clause moves first?`), v).toBe(false);
      for (const lead of ['go on to', 'start to', 'begin to']) expect(ABOUT_AN_ANSWER.test(`Before you ${lead} ${v} your answer, what would you check first?`), `${lead} ${v}`).toBe(false);
    }
    for (const q of [
      'Before you give Diego your recommendation, what would you confirm?',
      'Before you send them your reply, who has to see the draft?',
      'Before you offer her your view, what would you want to know?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
  });

  test('nothing else passes by that form: a past form, an adverb or a modal before the verb, and every other verb (above all one that presupposes the answer was given) stay refused (Task 59)', () => {
    for (const q of [
      'After you frame your answer to the vendor, what changes?',
      'After you shape your advice, which of the terms moves?',
      'Before you gave your advice, what did you check?',
      'Before you shaped your advice, what did you check?',
      'Before you revised your advice, what did you check?',
      'Before you changed your answer, what did you check?',
      'Before you defended your advice to the board, who objected?',
      'Before you told the board your advice, what did you check?',
      'Before you stood by your answer, what did you check?',
      'Before you just change your answer, what would you check?',
      'Before you can defend your advice, what would you check?',
      'Before you really reconsider your recommendation, what would you check?',
      'Before you can shape your advice, what would you check?',
      'Before you just give your advice, what would you check?',
      'Before you defend your answer to the vendor, what would you check?',
      'Before you change your recommendation, what would you check?',
      ...['rethink', 'revisit', 'update', 'amend', 'reverse', 'retract', 'walk back', 'soften', 'restate', 'repeat', 'go back on', 'double down on', 'reconsider', 'revise']
        .map((v) => `Before you ${v} your advice, what would you check?`),
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
  });

  test('a past form of the verb is refused whatever it does to your answer; a present, future or modal form is not', () => {
    for (const q of [
      'What did the lender need from your answer on the escrow?',
      'How did the buyer react to your advice on the escrow?',
      'What did Ingrid take from your answer?',
      'What did she get from your advice earlier?',
      'Who read your reply to the lender?',
      'What did the buyer hear from your response?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
    for (const q of [
      'What would Ingrid need from your advice to say yes?',
      'What will the lender need from your answer?',
      'What does the buyer need from your reply to say yes?',
      'What should the buyer take from your recommendation?',
      'Once the buyer reads your response, what changes?',
      'Who gets your proposal first?',
      'What would really change your recommendation on the escrow clause?',
      'Which terms could be settled before you give Ingrid your recommendation?',
      'What will the buyer have once you send the lender your advice?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
  });

  test('what the learner already said or gave is refused through a little word or a contraction, and the verbs of the closed list', () => {
    for (const q of [
      'Which part of the advice you just gave would Ingrid push back on?',
      'Does the recommendation you just made cover the cap?',
      'Does the advice you already gave cover the cap?',
      "Does the answer you've given cover the cap?",
      'Does what you just said hold for the cap?',
      "Does what you'd proposed hold for the cap?",
      'Does the reply you drafted cover the cap?',
      'Does the point you raised earlier cover the cap?',
      "Does what you've already advised cover the cap?",
      'Does what you suggested hold?',
      'Does what you recommended hold?',
      'Does what you wrote hold?',
      'How has your view on the cap changed?',
      'Has your position on the escrow shifted?',
      'After you put your recommendation to Ingrid, what changed?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
    // "your point" alone is no reason; a point of the deal is not the learner's
    for (const q of ['What is your point about the cap?', 'Does the point the buyer raised earlier cover the cap?', 'What would you say about the cap?']) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
  });

  test('a future form is not refused, with "going to", "likely to", a compound subject, and a change that is yet to come; a modal perfect is', () => {
    for (const q of [
      'What is the buyer going to need from your answer?',
      'What is the lender likely to take from your advice?',
      'What are the lender and the buyer about to read in your reply?',
      'What will the lender and the buyer each need from your answer?',
      'What do the lender and the buyer each need from your answer?',
      'What do the lender, the buyer and their advisers each need from your answer to say yes?',
      'What would make you change your advice on the cap?',
      'What could make you change your recommendation?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
    for (const q of ['Who would have read your reply by now?', 'What may have reached the lender in your answer?', 'Would you change your advice if the buyer pushed back?', 'What did the lender and the buyer each need from your answer?']) {
      expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
    }
  });

  test('a word in the gap that shows the answer was given (a verb of what the learner said or gave) blocks the exemption, as a past auxiliary does', () => {
    for (const q of [
      'What would the lender, given what you said yesterday, need from your answer?',
      'What will the lender, who you told earlier, need from your answer?',
      'What is Ingrid, who read what you wrote, likely to take from your recommendation?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
    // the same sentences without those words are future forms and pass
    for (const q of [
      'What would the lender, knowing what the buyer asked, need from your answer?',
      'What will the lender, who the buyer called earlier, need from your answer?',
      'What is Ingrid, who reads the draft, likely to take from your recommendation?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
  });

  test('"put" is past as much as present: not yet given after "before", "until", "once", "when"; given after "after"', () => {
    for (const q of ['What will Ingrid ask before you put your recommendation to her?', 'What should be ready when you put your advice to the lender?']) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
    for (const q of ['What changed after you put your recommendation to Ingrid?']) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
  });

  test('"your X needs" is of the present: a past "needed" is a given answer', () => {
    expect(ABOUT_AN_ANSWER.test('What your answer needs to cover is the cap: does it?')).toBe(false);
    expect(ABOUT_AN_ANSWER.test('What your reply needed to cover was the cap: did it?')).toBe(true);
  });

  test('every noun and every verb of the awaited-or-acted-on forms is tested', () => {
    const nouns = ['answer', 'reply', 'response', 'advice', 'recommendation', 'proposal', 'suggestion'];
    const present = ['needs', 'reads', 'reaches', 'hears', 'gets', 'receives', 'takes', 'accepts', 'acts on', 'reacts to', 'responds to'];
    const modal = ['need', 'read', 'reach', 'hear', 'get', 'receive', 'take', 'accept', 'act on', 'react to', 'respond to'];
    for (const n of nouns) {
      for (const v of present) expect(ABOUT_AN_ANSWER.test(`Once the buyer ${v} your ${n}, what changes?`), `${v} your ${n}`).toBe(false);
      for (const v of modal) {
        expect(ABOUT_AN_ANSWER.test(`What would the buyer ${v} your ${n} first?`), `would ${v} your ${n}`).toBe(false);
        expect(ABOUT_AN_ANSWER.test(`What did the buyer ${v} your ${n} first?`), `did ${v} your ${n}`).toBe(true);
      }
      expect(ABOUT_AN_ANSWER.test(`What does your ${n} need to make happen?`), `your ${n} need`).toBe(false);
      expect(ABOUT_AN_ANSWER.test(`What did your ${n} need to make happen?`), `did your ${n} need`).toBe(true);
      expect(ABOUT_AN_ANSWER.test(`Which assumptions would change your ${n} if they were false?`), `change your ${n}`).toBe(false);
    }
  });

  test('what the learner gave, made, sent or offered is refused: "the answer you gave", "the point you made earlier"', () => {
    for (const q of [
      'How does the answer you gave on the escrow affect the cap?',
      'Does the point you made earlier hold for the cap?',
      'What did the advice you sent before leave out?',
      'Does the recommendation you offered above still hold?',
      'How does the reply you wrote earlier read to the lender?',
      'Does the call you made on the escrow hold?',
    ]) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
    // the deal's own answer, or someone else's, is not
    for (const q of ['How does the answer the lender gave on the escrow affect the cap?', 'Does the point the buyer made earlier hold for the cap?']) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
  });

  test('one list of nouns for every form: "your recommendation" is as "your advice" is', () => {
    for (const n of ['answer', 'reply', 'response', 'advice', 'recommendation', 'proposal', 'suggestion']) {
      expect(ABOUT_AN_ANSWER.test(`Where does your ${n} leave the lender exposed?`), n).toBe(true);
      expect(ABOUT_AN_ANSWER.test(`How would your ${n} on the cap change if the lender were smaller?`), n).toBe(true);
    }
  });

  test('the given / based on and the "earlier" forms each catch what the bare nouns do not', () => {
    // "call", "position", "draft" are no bare noun of the rule: only these two forms catch them
    for (const q of ['Given your position on the cap, who decides?', 'In light of your draft, what would the buyer ask?', 'Based on your call, what follows?']) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
    for (const q of ['Does your earlier call on the escrow hold?', 'What did your previous draft leave out?', 'Is your first position on the cap still right?']) expect(ABOUT_AN_ANSWER.test(q), q).toBe(true);
    // without those words they are no mark
    for (const q of ['What would your call on the escrow be?', 'What will your draft say about the cap?', 'What is your position on the cap?']) expect(ABOUT_AN_ANSWER.test(q), q).toBe(false);
  });

  test('"if you answered now" supposes an answer not yet given, and is not refused; "you answered" is', () => {
    expect(ABOUT_AN_ANSWER.test('If you answered now, what would you say about the escrow?')).toBe(false);
    expect(ABOUT_AN_ANSWER.test('Suppose you advised against it: what would the buyer do?')).toBe(false);
    expect(ABOUT_AN_ANSWER.test('When you answered Ingrid, what did you leave out?')).toBe(true);
  });
});

describe('the limits of the forms: what is still refused, and what gets through on purpose', () => {
  const reliesOn = (more: string, says: string) => {
    const s = clone(situation);
    const pts = clone(points);
    s.facts.who.text += ` ${more}`;
    pts[0].reveal += ` ${says}`;
    return stepFindings(s, pts, 0).map((f) => f.problem).filter((p) => /relies on/.test(p));
  };
  const refusal = (word: string) => `points.0.reveal: relies on "${word}", which the situation does not mention`;
  const TEXT = 'The matter of billing is open, and marketing says to turn the page; the base fee, the stream and the ledger are fixed.';

  test('a name in quotation marks is a name: only the first word of a quoted passage of three words or more opens a sentence', () => {
    expect(reliesOn('', 'The vendor\'s "Quillmoor" product would fail.')).toEqual([refusal('Quillmoor')]);
    expect(reliesOn('', 'Use the "Brenwick" desk.')).toEqual([refusal('Brenwick')]);
    expect(reliesOn('', 'The "Quillmoor Plus" product would fail.')).toEqual([refusal('Quillmoor'), refusal('Plus')]);
    expect(reliesOn('', 'He said "Please hold the line now" to Ingrid.')).toEqual([]);
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: 'Can you check the "Quillmoor" deal?' }, 'The brief says Wexcombe signs.', [])).toEqual(['Quillmoor']);
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: 'He wrote: "Please sign by the 15th."' }, 'The brief says Wexcombe signs.', [])).toEqual([]);
  });

  test('a word is an ordinary word only by what the other texts of the situation say of it, never by the ask itself, in both checks', () => {
    const brief = 'The brief says Wexcombe signs.';
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: 'Can you ask Mark to mark up the draft?' }, brief, [])).toEqual(['Mark']);
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: 'Can you ask Price whether the price holds?' }, brief, [])).toEqual(['Price']);
    // held in lower case by the brief, they are ordinary words
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: 'Can you ask Price whether the price holds?' }, 'The price is open, and Wexcombe signs.', [])).toEqual([]);
    // the point check says the same of its own text
    expect(reliesOn('', 'Ask Price whether the price holds.')).toEqual([refusal('Price')]);
    expect(reliesOn('The price is open.', 'Ask Price whether the price holds.')).toEqual([]);
  });

  test('a quotation mark that is never closed quotes nothing, even where a later mark exists; only a closed passage of three words or more has an opener', () => {
    expect(reliesOn('', 'Use the "Quillmoor desk now. Then say "yes".')).toEqual([refusal('Quillmoor')]);
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: 'Can you check the "Quillmoor deal now? Then say "yes".' }, 'The brief says Wexcombe signs.', [])).toEqual(['Quillmoor']);
    expect(reliesOn('', 'He said "Please hold the line now" and then "yes" again.')).toEqual([]);
    expect(reliesOn('', 'He said “Please hold the line now” to us.')).toEqual([]);
  });

  test('a quotation mark that is never closed quotes nothing: the word after it is checked, in both checks', () => {
    expect(reliesOn('', 'Use the "Quillmoor desk now.')).toEqual([refusal('Quillmoor')]);
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: 'Can you check the "Quillmoor deal now?' }, 'The brief says Wexcombe signs.', [])).toEqual(['Quillmoor']);
    const text = 'He said "Please hold the line now" to us.';
    const please = tokens(text).find((t) => t.word === 'Please')!;
    expect(opensQuotation(please, text)).toBe(true);
    expect(opensQuotation(please, 'He said "Please hold the line now to us.')).toBe(false);
  });

  test('a held word plus a derivational ending, or the start or the end of a held word, is not held; its inflection is', () => {
    for (const word of ['Turner', 'Matt', 'Bill', 'Mark', 'Basely', 'Streamly', 'Streamer', 'Ledgerly', 'Vertexal', 'Tidewelly', 'Tidewellic']) {
      expect(reliesOn(TEXT, `The ${word} desk would fail.`), word).toEqual([refusal(word)]);
    }
    // the held word itself, its plural, and an inflection with ed or ing, are held
    expect(reliesOn(TEXT, 'The Base, the Streams and the Streaming desks would fail, as the Billing did.')).toEqual([]);
    expect(sameForm('rated', 'rate')).toBe(true);
    expect(sameForm('rating', 'rate')).toBe(true);
    expect(sameForm('stopped', 'stop')).toBe(true);
    expect(sameForm('stopping', 'stop')).toBe(true);
    expect(sameForm('matter', 'matt')).toBe(false);
    expect(sameForm('bill', 'billing')).toBe(false);
    expect(sameForm('turner', 'turn')).toBe(false);
    // "carried" is "carry" with "ed" (a final "y" becomes "ied")
    expect(sameForm('carried', 'carry')).toBe(true);
    expect(sameForm('carried', 'carr')).toBe(false);
    expect(holdsWord('Carried', holdOf(['Today, they carry the load and the claim.']))).toBe(true);
    // a date is held only as itself (or its plural), never as a form of another word
    expect(holdsWord('March', holdOf(['Today, they are marching and the matter stands.']))).toBe(false);
    expect(holdsWord('March', holdOf(['Today, the March meeting stands.']))).toBe(true);
  });

  test('only the closed contractions are contractions; any other word with an apostrophe is checked as a name', () => {
    for (const word of ["O'Neill", "D'Angelo", "O'Malley"]) expect(reliesOn('', `Ask ${word} about the fee.`), word).toEqual([refusal(word)]);
    expect(reliesOn('', "We're sure, I've said so, I'll check, he'd agree, I'm in, and they don't mind. Let's go, and That's it.")).toEqual([]);
    expect(strayNames({ name: 'Ingrid', role: 'VP', text: "Ask O'Neill, and D'Angelo too." }, 'The brief says Wexcombe signs.', []).sort()).toEqual(["D'Angelo", "O'Neill"]);
  });

  test("\"'ll\" and \"'d\" are a contraction only on a pronoun or on a word the situation holds in lower case; the others of the closed list are on any word", () => {
    const hold = holdOf(['Today the team signs, and the lender waits.']);
    for (const word of ["they'll", "She'd", "It'll", "who'll", "team'll", "lender'd"]) expect(isContraction(word, hold), word).toBe(true);
    for (const word of ["Quillmoor'll", "Brenwick'd", "Brenwick’d"]) expect(isContraction(word, hold), word).toBe(false);
    for (const word of ["isn't", "Quillmoor're", "Brenwick've", "Dornfield'm"]) expect(isContraction(word, hold), word).toBe(true);
    for (const word of ["O'Neill", "D'Angelo", "Quillmoor's"]) expect(isContraction(word, hold), word).toBe(false);
    expect(isContraction("they'll")).toBe(true);
    expect(isContraction("team'll")).toBe(false);
    // a held word that is capitalized (a name) does not license "'ll": only a word held in lower case does
    expect(isContraction("Tidewell'll", holdOf(['Today Tidewell signs.']))).toBe(false);
    expect(isContraction("tidewell'll", holdOf(['Today the tidewell signs.']))).toBe(true);
    expect(reliesOn('', 'Then Quillmoor\'ll sign, and Brenwick\'d agree.')).toEqual([refusal("Quillmoor'll"), refusal("Brenwick'd")]);
  });

  test('an abbreviation is the initials of three or more words that stand together, each capitalized in the situation', () => {
    const hold = holdOf(['Today, the Center of Excellence meets, and the red apple and the blue boat sat there.']);
    expect(holdsWord('CoE', hold)).toBe(true);
    expect(holdsWord('Rab', hold)).toBe(false);
    expect(holdsWord('Tc', holdOf(['Today, Tidewell Cold signs.']))).toBe(false);
    expect(holdsWord('Reps', holdOf(['The representations and warranties are open.']))).toBe(false);
    expect(holdsWord('Mark', holdOf(['The marketing team signs.']))).toBe(false);
  });

  test('a demonym of a place the situation holds, by each of the four endings, singular or plural, is the place', () => {
    // each ending, on a place the finder knows, as it stands or with its final vowel dropped: n (Estonia), an (Hawaii), ian (Italy), ese (China, Malta)
    const where = holdOf(['Today, the Estonia and Hawaii and Italy and China and Malta and Germany and Iraq desks sign.']);
    for (const word of ['Estonian', 'Estonians', 'Hawaiian', 'Hawaiians', 'Italian', 'Italians', 'Chinese', 'Maltese']) {
      expect(holdsWord(word, where), word).toBe(true);
    }
    // not by any other ending: "ic", "i" and "ish" are gone, and a place the situation does not hold is not made held
    for (const word of ['Chinic', 'Chini', 'Germani', 'Germic', 'Germish', 'Estonish', 'Germanic', 'Iraqi', 'Marian']) expect(holdsWord(word, where), word).toBe(false);
    // the known limits: some non-words pass, some real demonyms are refused
    expect(holdsWord('Chinan', where)).toBe(true);
    expect(holdsWord('Panamanian', holdOf(['Today, the Panama desk signs.']))).toBe(false);
    expect(holdsWord('Estonian', holdOf(['Today, Wexcombe signs.']))).toBe(false);
    expect(holdsWord('Marian', holdOf(['Today, Maria is in charge.']))).toBe(false);
  });

  test('what the old whole-word match held is still held (so no kept text is newly refused)', () => {
    const base = ['claim', 'rate', 'party', 'box', 'service', 'term'];
    const held = new Set(base);
    const hold = holdOf([`Today, ${base.join(' and ')} stand.`]);
    for (const w of [...base, ...base.map((b) => `${b}s`), ...base.map((b) => `${b}es`), 'claims', 'rates', 'boxes', 'terms']) {
      if (sameWord(w, held)) expect(holdsWord(w, hold), w).toBe(true);
    }
  });

  test('a misspelt name is refused as it always was, in an ask and in a point: the same problem line, asked again, nothing put right', async () => {
    const withAsk = (word: string): ScriptEntry[] => {
      const s = clone(reply);
      s.ask.text = `Can you check what ${word}'s lawyer sent back? I'd like to sign by the 15th.`;
      return [{ purpose: 'generate_scenario', reply: s }, ...good().slice(1)];
    };
    const seen: Attempt[] = [];
    const lost = await generateScenario(new ScriptedProvider([...withAsk('Tidewel').slice(0, 1), ...withAsk('Tidewel').slice(0, 1), ...withAsk('Tidewel').slice(0, 1), ...good().slice(1)]), plan, content, ID, { onAttempt: (a) => void seen.push(a) });
    expect(lost.ok).toBe(false);
    const asks = seen.filter((a) => a.step === 'situation');
    expect(asks.length).toBeGreaterThan(1);
    expect(asks.every((a) => !a.ok && a.problems.length === 1 && /^ask\.text: names "Tidewel", which the brief and the facts never mention; say in the brief what Tidewel is/.test(a.problems[0]))).toBe(true);
    expect(asks.some((a) => 'corrected' in a)).toBe(false);
    const withPoint = (word: string): ScriptEntry[] => {
      const script = good();
      const p0 = clone(points[0]);
      p0.reveal += ` The claim would fall on ${word} alone.`;
      script[1] = { purpose: 'generate_point', reply: p0 };
      return script;
    };
    const seenPoints: Attempt[] = [];
    await generateScenario(new ScriptedProvider([...withPoint('Tidewel').slice(0, 2), ...withPoint('Tidewel').slice(1, 2), ...withPoint('Tidewel').slice(1, 2), ...good().slice(2)]), plan, content, ID, { onAttempt: (a) => void seenPoints.push(a) });
    const first = seenPoints.filter((a) => a.step === 'point' && a.n === 1);
    expect(first.length).toBe(3);
    expect(first.every((a) => !a.ok && a.problems.length === 1 && a.problems[0] === 'points.0.reveal: relies on "Tidewel", which the situation does not mention')).toBe(true);
    expect(first.some((a) => 'corrected' in a)).toBe(false);
  });
});

describe('a word is compared with the situation by its parts and forms', () => {
  const reliesOn = (editSituation: (s: Situation) => void, editPoint: (p: WrittenPoint) => void) => {
    const s = clone(situation);
    const pts = clone(points);
    editSituation(s);
    editPoint(pts[0]);
    return stepFindings(s, pts, 0).map((f) => f.problem).filter((p) => /relies on/.test(p));
  };
  const refusal = (word: string) => `points.0.reveal: relies on "${word}", which the situation does not mention`;
  /** What the reveal says, after `says`, with the situation given one more sentence. */
  const withReveal = (says: string, more = '') => reliesOn((s) => void (s.facts.who.text += ` ${more}`), (p) => void (p.reveal += ` ${says}`));

  test('a hyphenated word is taken apart: it passes where each of its names is held, and is refused where one is not', () => {
    // (a way through, on purpose: a compound whose every capitalized part is a held word)
    expect(withReveal('The Tidewell-hosted service and the Ingrid-run desk would fail.')).toEqual([]);
    expect(withReveal('The Tidewell-owned and Quillmoor-owned desks would fail.')).toEqual([refusal('Quillmoor-owned')]);
    // a part that is no name (lower case, a single letter) is not read
    expect(withReveal('The Tidewell-to-Ingrid path and the Tidewell-U route would fail.')).toEqual([]);
  });

  test('an acronym, its plural, and a hyphenated word with one, are no name; a name made of capitals and lower case is read', () => {
    expect(withReveal('The KPIs and the SLA-backed terms and the AI-related terms would decide it.')).toEqual([]);
    expect(withReveal('The Quillmoor-backed terms would decide it.')).toEqual([refusal('Quillmoor-backed')]);
  });

  test('a contraction, a word that opens a quotation, and an ordinary word are no name; an invented name beside them is', () => {
    expect(withReveal("We're sure, and I've said so: \"Please hold it,\" and \"Flag it for Ingrid.\"")).toEqual([]);
    expect(withReveal('The Dusk Harbor would fail.', 'Our dusk harbor depot is closed.')).toEqual([]);
    expect(withReveal('The Dusk Harbor would fail.')).toEqual([refusal('Dusk'), refusal('Harbor')]);
    // a region of a country is a place, as a continent is
    expect(withReveal('The East Coast would fail.')).toEqual([]);
    expect(withReveal('Ask Brenwick, and "Brenwick" will say.')).toEqual([refusal('Brenwick')]);
  });

  test('a plural or derived form of a held word is that word; a name made by adding a letter or a syllable is not', () => {
    expect(withReveal('The Ingrids would fail, and the Tidewells would pay.')).toEqual([]);
    expect(sameForm('rated', 'rate')).toBe(true);
    expect(sameForm('rating', 'rate')).toBe(true);
    expect(sameForm('marian', 'maria')).toBe(false);
    expect(sameForm('vertexan', 'vertex')).toBe(false);
  });

  test('a word that is the initials of capitalized words that stand together passes; one that is not is refused', () => {
    const hold = holdOf(['Today, the Center of Excellence meets, with the representations and warranties and the communications plan.']);
    expect(holdsWord('CoE', hold)).toBe(true);
    for (const word of ['Quillmoor', 'Excel', 'Reps', 'Comms']) expect(holdsWord(word, hold), word).toBe(false);
    // the initials are of words that stand together: not of two words apart
    expect(holdsWord('CoW', holdOf(['The Center of the plan, and then a Wholesale deal.']))).toBe(false);
  });

  test('"U.S." and "US" are one word; a day or a month is held only as itself', () => {
    expect(holdsWord('US', holdOf(['Data stays in the U.S. only.']))).toBe(true);
    expect(withReveal('The data stays in the US-hosted region.', 'The U.S. region is used.')).toEqual([]);
    expect(withReveal('It closes on Thursday.')).toEqual(['points.0.reveal: relies on "Thursday", which the situation does not mention']);
  });

  test('a word that is in the situation only inside a hyphenated word is held', () => {
    expect(withReveal('The FedRAMP review would fail.', 'The FedRAMP-authorized option is open.')).toEqual([]);
  });

  test('an invented name, and a made-up name beside a held one, are refused as before', () => {
    expect(withReveal('The bill would go to Dornfield.')).toEqual([refusal('Dornfield')]);
    expect(withReveal('Ask Brenwick about it.')).toEqual([refusal('Brenwick')]);
  });

});

describe('a place, and a Title-Case label, are not names the situation does not mention', () => {
  /** What the name rule says of a point whose situation and point are edited: only its "relies on" lines. */
  const reliesOn = (editSituation: (s: Situation) => void, editPoint: (p: WrittenPoint) => void) => {
    const s = clone(situation);
    const pts = clone(points);
    editSituation(s);
    editPoint(pts[0]);
    return stepFindings(s, pts, 0).map((f) => f.problem).filter((p) => /relies on/.test(p));
  };
  const same = () => undefined;
  const refusal = (path: string, word: string) => `${path}: relies on "${word}", which the situation does not mention`;

  test('a place the situation holds in another form is not an unknown name', () => {
    expect(JSON.stringify(situation)).not.toMatch(/afric/i);
    expect(reliesOn(
      (s) => void (s.facts.where.text = 'The routing data is moved to servers in several African countries.'),
      (p) => void (p.reveal += ' The data would sit in Africa, away from Larkspur.'),
    )).toEqual([]);
  });

  test('a continent or region the situation does not mention at all is still not an unknown name', () => {
    expect(JSON.stringify(situation)).not.toMatch(/europe|oceania|middle east/i);
    for (const place of ['Europe', 'Southeast Asia', 'North America', 'Middle East', 'Oceania', 'Latin America']) {
      expect(reliesOn(same, (p) => void (p.reveal += ` The risk differs in ${place} than it does here.`)), place).toEqual([]);
    }
  });

  test('a made-up name is still refused', () => {
    expect(reliesOn(same, (p) => void (p.reveal += ' The bill would go to Dornfield Logistics.'))).toEqual([refusal('points.0.reveal', 'Dornfield')]);
    expect(reliesOn(same, (p) => void (p.reveal += ' Ask Brenwick about the bill before Ingrid says yes.'))).toEqual([refusal('points.0.reveal', 'Brenwick')]);
  });

  test('a name built from a held name plus a suffix is still refused', () => {
    expect(reliesOn((s) => void (s.facts.who.text += ' Maria runs the claims desk.'), (p) => void (p.reveal += ' The claims desk under Marian would field it.')))
      .toEqual([refusal('points.0.reveal', 'Marian')]);
    expect(reliesOn((s) => void (s.facts.who.text += ' The vendor is Vertex.'), (p) => void (p.reveal += ' The Vertexan team would be slow to answer.')))
      .toEqual([refusal('points.0.reveal', 'Vertexan')]);
  });

  test('a misspelling of something the situation holds is still refused', () => {
    expect(reliesOn((s) => void (s.facts.who.text += ' The Indemnity clause is still open.'), (p) => void (p.reveal += ' The Indemnitty clause would carry it.')))
      .toEqual([refusal('points.0.reveal', 'Indemnitty')]);
  });

  test("a notice's label in Title Case is not read for names, and the same words in its text, the question or the reveal are", () => {
    const label = 'Weighed Hidden Leverage Carefully';
    expect(reliesOn(same, (p) => void (p.second.label = label))).toEqual([]);
    expect(reliesOn(same, (p) => void (p.key.label = label))).toEqual([]);
    expect(reliesOn(same, (p) => { p.second.label = label; p.second.text += ' It showed Hidden Leverage here.'; }))
      .toEqual([refusal('points.0.notices.1.text', 'Hidden'), refusal('points.0.notices.1.text', 'Leverage')]);
    expect(reliesOn(same, (p) => { p.second.label = label; p.question = `If a load spoils, who weighs Hidden Leverage at Larkspur first, and who pays?`; }))
      .toEqual([refusal('points.0.question', 'Hidden'), refusal('points.0.question', 'Leverage')]);
    expect(reliesOn(same, (p) => { p.second.label = label; p.reveal += ' That is Hidden Leverage.'; }))
      .toEqual([refusal('points.0.reveal', 'Hidden'), refusal('points.0.reveal', 'Leverage')]);
  });

  test('a label that is not in Title Case is read as before', () => {
    expect(reliesOn(same, (p) => void (p.second.label = 'Weighed Quillmoor leverage carefully'))).toEqual([refusal('points.0.notices.1.label', 'Quillmoor')]);
    expect(reliesOn(same, (p) => void (p.second.label = 'Weighed the Quillmoor angle'))).toEqual([refusal('points.0.notices.1.label', 'Quillmoor')]);
  });

  test('a month or a date is treated as before', () => {
    expect(JSON.stringify(situation)).not.toMatch(/october|thursday/i);
    expect(reliesOn(same, (p) => void (p.reveal += ' It was signed on October 1.'))).toEqual([refusal('points.0.reveal', 'October')]);
    expect(reliesOn(same, (p) => void (p.second.text += ' The Thursday deadline matters.'))).toEqual([refusal('points.0.notices.1.text', 'Thursday')]);
    // In a Title-Case label a date is read as it is anywhere else.
    expect(reliesOn(same, (p) => void (p.second.label = 'Weighed The Thursday Deadline'))).toEqual([refusal('points.0.notices.1.label', 'Thursday')]);
  });

  test('a situation that says a region by its adjective, and a reveal that names the region, is kept', () => {
    const s = clone(situation);
    s.facts.where.text = 'The routing data is moved from Larkspur to servers in several Latin American countries.';
    const pts = clone(points);
    pts[0].reveal += ' The move to Latin America adds a rule of its own, which finance would pay to meet.';
    expect(stepFindings(s, pts, 0).map((f) => f.problem)).toEqual([]);
  });
});

describe('the device writes the title (ruling P-2)', () => {
  /** A sentence of each of the three briefs a large hosted model wrote, with the other side's name and the deal type. */
  const REAL = [
    {
      deal: 'consulting services agreement',
      brief: 'Halverline plans to engage Ferrowind Security under a three-year consulting services agreement to staff part of its security operations.',
      counterparty: 'Ferrowind Security',
      title: 'Consulting services agreement: Ferrowind Security',
      // The title the model wrote: "Multiyear SOC operations consulting deal with Ferrowind Security amid shifting cyber rules".
      giveaway: ['amid', 'shifting', 'cyber', 'rules'],
    },
    {
      deal: 'strategic partnership',
      brief: 'For the past two months the product team has negotiated a five-year strategic partnership with Corvane Labs, a startup.',
      counterparty: 'Corvane Labs',
      title: 'Strategic partnership: Corvane Labs',
      // "Routing engine partnership: escrow or something else when the law moves mid-term".
      giveaway: ['escrow', 'something', 'else', 'law', 'moves', 'mid-term'],
    },
    {
      deal: 'enterprise software license',
      brief: "Keystone Realty Group, a large regional brokerage, has agreed to a three-year enterprise license. Keystone's procurement team returned the agreement on Keystone's own template with redlines.",
      counterparty: 'Keystone Realty Group',
      title: 'Enterprise software license: Keystone Realty Group',
      // "Keystone Realty wants custom valuation features built into our license, and wants to own them".
      giveaway: ['wants', 'custom', 'valuation', 'features', 'built', 'own', 'them'],
    },
  ];
  const wordsIn = (t: string) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).filter(Boolean));

  test('the forms, as copy', () => {
    expect(TITLE_FORM).toBe('{Deal type}: {counterparty}');
    expect(TITLE_FALLBACK_FORM).toBe("{Deal type}: {name}'s question");
    expect(SECOND_LOOK_TITLE_FORM).toBe('{Deal type}: {counterparty}, a second look');
    expect(SECOND_LOOK_FALLBACK_FORM).toBe("{Deal type}: {name}'s question, a second look");
  });

  test("a second look's title is the same title with the form's ending, on either form, and a name with \"$\" goes in as given", () => {
    const brief = 'We supply Cash$& Carry with parts.';
    expect(titleFor('OEM agreement', 'Cash$& Carry', brief, 'Amara', true)).toEqual({ title: 'OEM agreement: Cash$& Carry, a second look', form: 'counterparty' });
    expect(titleFor('OEM agreement', '', brief, 'Jo$&n', true)).toEqual({ title: "OEM agreement: Jo$&n's question, a second look", form: 'colleague' });
    // Without the flag, the title is what it was.
    expect(titleFor('OEM agreement', 'Cash$& Carry', brief, 'Amara')).toEqual({ title: 'OEM agreement: Cash$& Carry', form: 'counterparty' });
    expect(titleFor('OEM agreement', '', brief, 'Jo$&n', false)).toEqual({ title: "OEM agreement: Jo$&n's question", form: 'colleague' });
  });

  test("a second look's title fits its cap with the longest deal type and the longest name a title takes", () => {
    const longest = [...DEAL_TYPES].sort((a, b) => b.length - a.length)[0];
    const name = `Ferrowind ${'x'.repeat(COUNTERPARTY_MAX - 10)}`;
    expect(name).toHaveLength(COUNTERPARTY_MAX);
    const made = titleFor(longest, name, `We engage ${name} now.`, 'Amara', true);
    expect(made.form).toBe('counterparty');
    expect(made.title.length).toBeLessThanOrEqual(120);
    expect(GivenSituationSchema.shape.title.safeParse(made.title).success).toBe(true);
  });

  test.each(REAL)('$counterparty: the title is the deal type and the name, and holds no word of the title the model wrote', ({ deal, brief, counterparty, title, giveaway }) => {
    const made = titleFor(deal, counterparty, brief, 'Amara');
    expect(made).toEqual({ title, form: 'counterparty' });
    const words = wordsIn(made.title);
    for (const w of giveaway) expect(words.has(w), w).toBe(false);
  });

  test.each([
    ['a name the brief does not hold', 'Brightwater Mills'],
    ['a name in another case than the brief writes it', 'ferrowind security'],
    ['part of a longer word in the brief', 'Ferrowin'],
    ['an empty name', ''],
    ['a name of over 60 characters, though the brief holds it', `Ferrowind Security ${'and Partners '.repeat(4)}`.trim()],
  ])('%s gives the fallback, with no refusal', (_what, name) => {
    const brief = `${REAL[0].brief} ${name.length > 60 ? name : ''}`.trim();
    expect(titleFor('consulting services agreement', name, brief, 'Amara')).toEqual({ title: "Consulting services agreement: Amara's question", form: 'colleague' });
  });

  test('a reply with no counterparty, or one that is not a string, parses with an empty name and gets the fallback title, with no call more', async () => {
    const { counterparty: _c, ...noName } = clone(reply);
    for (const sent of [noName, { ...noName, counterparty: null }, { ...noName, counterparty: 42 }, { ...noName, title: 'An old-shape title' }]) {
      const parsed = SituationSchema.safeParse(sent);
      expect(parsed.success).toBe(true);
      expect(parsed.success && parsed.data.counterparty).toBe('');
    }
    const q = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { ...noName, title: 'An old-shape title' } }, ...good().slice(1)]);
    const r = await generateScenario(q, plan, content, ID);
    expect(r.ok && r.value.scenario.title).toBe(`${DEAL}: ${colleague.name}'s question`);
    expect(q.calls).toHaveLength(4);
    // The cap stays: a name longer than any brief does not parse.
    expect(SituationSchema.safeParse({ ...noName, counterparty: 'a'.repeat(901) }).success).toBe(false);
  });

  test('the name goes in as given: a "$" in it is a character, never a replacement pattern', () => {
    for (const name of ['Cash$& Carry', 'U$$ Holdings', "Pay$' Co", 'Ten$1 Labs']) {
      expect(titleFor('OEM agreement', name, `We supply ${name} with parts.`, 'Amara')).toEqual({ title: `OEM agreement: ${name}`, form: 'counterparty' });
    }
    expect(titleFor('OEM agreement', '', 'A brief.', 'Jo$&n').title).toBe("OEM agreement: Jo$&n's question");
  });

  test('a name is used only if it opens with a capital letter or a digit; a phrase of the brief in lower case gives the fallback', () => {
    const brief = 'Halverd Freight Systems plans to license from a startup whose hosted route-optimization engine runs its dispatch, and from 3Point Labs.';
    expect(titleFor('strategic partnership', 'a startup whose hosted route-optimization engine', brief, 'Ravi')).toEqual({ title: "Strategic partnership: Ravi's question", form: 'colleague' });
    expect(titleFor('strategic partnership', '3Point Labs', brief, 'Ravi')).toEqual({ title: 'Strategic partnership: 3Point Labs', form: 'counterparty' });
    // The learner's own company, given as the other side, is not told apart: the stated cost is a wrong title.
    expect(titleFor('strategic partnership', 'Halverd Freight Systems', brief, 'Ravi').form).toBe('counterparty');
  });

  test('a name is taken trimmed, and one of exactly 60 characters standing in the brief is used', () => {
    expect(titleFor('consulting services agreement', '  Ferrowind Security  ', REAL[0].brief, 'Amara').form).toBe('counterparty');
    const sixty = `Ferrowind ${'x'.repeat(50)}`;
    expect(sixty).toHaveLength(COUNTERPARTY_MAX);
    expect(titleFor('consulting services agreement', sixty, `We engage ${sixty} now.`, 'Amara').form).toBe('counterparty');
  });

  test("a real company's name gives the fallback title, and the brief that holds it is refused by the existing rule", () => {
    expect(titleFor(DEAL, 'Microsoft', `${reply.brief} Microsoft hosts it.`, colleague.name)).toEqual({ title: `${DEAL}: ${colleague.name}'s question`, form: 'colleague' });
    const real = { ...clone(reply), counterparty: 'Microsoft', brief: `${reply.brief} Microsoft hosts it.` };
    const made = situationFrom(real, colleague, DEAL);
    expect(made.form).toBe('colleague');
    expect(made.situation.title).not.toContain('Microsoft');
    expect(situationProblems(made.situation, plan, content, ID)).toEqual(['brief: names a real company ("Microsoft"); every company must be invented']);
  });

  test('the scenario kept carries the device title, the attempt records its form, and a name not in the brief costs no call', async () => {
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider(good());
    const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
    expect(r.ok && r.value.scenario.title).toBe(`${DEAL}: Tidewell Cold Chain`);
    expect(attempts[0]).toMatchObject({ step: 'situation', ok: true, title: 'counterparty' });
    for (const a of attempts.slice(1)) expect(a.title).toBeUndefined();

    const elsewhere: ScriptEntry[] = [{ purpose: 'generate_scenario', reply: { ...clone(reply), counterparty: 'Some Other Firm' } }, ...good().slice(1)];
    const seen: Attempt[] = [];
    const q = new ScriptedProvider(elsewhere);
    const fallback = await generateScenario(q, plan, content, ID, { onAttempt: (a) => void seen.push(a) });
    expect(fallback.ok && fallback.value.scenario.title).toBe(`${DEAL}: ${colleague.name}'s question`);
    expect(seen[0]).toMatchObject({ step: 'situation', ok: true, title: 'colleague' });
    expect(q.calls.map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_point', 'generate_point', 'generate_point']);
  });

  test('the situation prompt asks for the counterparty in the title\'s place, says what it is, and asks for no title', () => {
    const { system, user } = situationPrompt(plan, content, ID);
    // The company's name is asked for in the place before it, with its own rule.
    expect(system).toContain('{ "company": "<the learner\'s company\'s name, exactly as the brief writes it>",\n  "counterparty": "<the other side\'s name, exactly as the brief writes it>",');
    expect(system).not.toContain('"title"');
    expect(`${system}\n${user}`).toContain(`- ${SITUATION_KEYS.companyName}.\n- ${SITUATION_KEYS.counterpartyName}.`);
  });

  test('a situation passed back keeps the device title, and a title past its cap cannot be passed back', async () => {
    const q = new ScriptedProvider(good().slice(1));
    const again = await generateScenario(q, plan, content, ID, { situation });
    expect(again.ok && again.value.scenario.title).toBe(situation.title);
    const long = await generateScenario(new ScriptedProvider(good().slice(1)), plan, content, ID, { situation: { ...clone(situation), title: 'a'.repeat(121) } });
    expect(long).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('property: for any accepted reply, every word of the title is a word of the deal type, the brief or the fallback form', async () => {
    const fallbackWords = wordsIn(TITLE_FALLBACK_FORM.replace('{Deal type}', '').replace('{name}', colleague.name));
    const briefWords = (s: string) => wordsIn(s);
    // Names drawn from the brief's own runs of words, from outside it, cut, padded, cased: every kind a model may give.
    const briefTokens = reply.brief.split(' ');
    // Each candidate once (Task 64 review, R1-M2: many runs of the brief's words repeat, and each is a full check).
    const candidates = [...new Set([
      ...briefTokens.flatMap((_, i) => [1, 2, 3, 4].map((n) => briefTokens.slice(i, i + n).join(' '))),
      'Some Other Firm', '', '   ', 'tidewell cold chain', 'Tidewell Cold Chain, a refrigerated trucking company', 'x'.repeat(80),
    ])];
    let accepted = 0;
    for (const deal of ['API integration partnership', 'consulting services agreement', 'OEM agreement']) {
      for (const name of candidates) {
        const r = SituationSchema.safeParse({ ...clone(reply), counterparty: name });
        if (!r.success) continue;
        const { situation: s } = situationFrom(r.data, colleague, deal);
        if (situationProblems(s, { ...plan, dealType: deal }, content, ID).length > 0) continue;
        accepted++;
        const allowed = new Set([...wordsIn(deal), ...briefWords(reply.brief), ...fallbackWords]);
        for (const w of wordsIn(s.title)) expect(allowed.has(w), `${deal} | ${name} | ${s.title}: ${w}`).toBe(true);
      }
    }
    expect(accepted).toBeGreaterThan(100);
    // Deterministic but slow (about 1,800 full checks): an explicit timeout with room, so a loaded parallel run cannot time it out.
  }, 30_000);
});

describe('a lead-in before the question (ruling P-3)', () => {
  test.each([
    ['two sentences', 'Ravi wants protection. What matters most here?', ['Ravi wants protection.', 'What matters most here?']],
    ['a decimal', 'Is a cap of 3.5 times the fees enough here?', ['Is a cap of 3.5 times the fees enough here?']],
    ['an abbreviation', 'Halden Inc. wants it signed. Who pays?', ['Halden Inc. wants it signed.', 'Who pays?']],
    ['"e.g."', 'Should a reseller, e.g. Brightwater, carry the risk?', ['Should a reseller, e.g. Brightwater, carry the risk?']],
    ['dotted initials', 'Hosted in the U.S. only, who holds the keys?', ['Hosted in the U.S. only, who holds the keys?']],
    ['a quoted phrase with its own stop and question mark', 'The note reads "Who pays? Not us." Who decides that?', ['The note reads "Who pays? Not us."', 'Who decides that?']],
    ['curly quotation marks', 'The note reads \u201cSign now. Ask later.\u201d What does it leave out?', ['The note reads \u201cSign now. Ask later.\u201d', 'What does it leave out?']],
    ['an exclamation', 'Stop there! Who pays?', ['Stop there!', 'Who pays?']],
    ['one sentence', 'Who pays when the load spoils?', ['Who pays when the load spoils?']],
    ['"no" at a sentence\'s end', 'The investors said no. What is each side keeping safe?', ['The investors said no.', 'What is each side keeping safe?']],
    ['"No." before a number', 'Clause No. 5 caps it. Who pays?', ['Clause No. 5 caps it.', 'Who pays?']],
    ['an ordinal date at a sentence\'s end', 'Kenji needs this signed by the 1st. What is the date actually for?', ['Kenji needs this signed by the 1st.', 'What is the date actually for?']],
    ['"St." before a name', 'The office in St. Louis signs it. Who pays?', ['The office in St. Louis signs it.', 'Who pays?']],
    ['a company\'s suffix before a capital ends the sentence', 'We signed with Halden Inc. Who pays if it fails?', ['We signed with Halden Inc.', 'Who pays if it fails?']],
    ['a company\'s suffix before lower case does not', 'Halden Co. wants it now. Who pays?', ['Halden Co. wants it now.', 'Who pays?']],
    ['"etc." at a sentence\'s end', 'It covers fees, credits, etc. Who decides?', ['It covers fees, credits, etc.', 'Who decides?']],
    ['"Mr." before a name', 'Mr. Okafor wants it. Who pays?', ['Mr. Okafor wants it.', 'Who pays?']],
    ['a short capitalised word and a stop inside a question that has no question mark yet: "Sec."', 'Would Sec. 2 still apply?', ['Would Sec. 2 still apply?']],
    ['the same with "Corp." before a capital', 'Does Brightwater Corp. Legal need to sign?', ['Does Brightwater Corp. Legal need to sign?']],
    ['the same with "Inc." after a lead-in', 'The date moves. Would Acme Inc. Legal agree?', ['The date moves.', 'Would Acme Inc. Legal agree?']],
    ['a sentence that does not open as a question still ends after "Inc."', 'Halden signed with Brightwater Inc. What changes?', ['Halden signed with Brightwater Inc.', 'What changes?']],
    ['a statement that opens with a question word still ends after a short capitalised name', 'What matters is the notice to Acme. Which first?', ['What matters is the notice to Acme.', 'Which first?']],
    ['a question that is not asked yet still ends after a name with no digit after it', 'Does this bind Halden. Which first?', ['Does this bind Halden.', 'Which first?']],
    ['a digit after a short capitalised word', 'Would Art. 5 or Ex. 3 govern?', ['Would Art. 5 or Ex. 3 govern?']],
    ['markdown emphasis after a stop is a closer', '**Both changes matter.** Which first?', ['**Both changes matter.**', 'Which first?']],
    ['an underscore after a stop is a closer', '_Both changes matter._ Which first?', ['_Both changes matter._', 'Which first?']],
    ['a stop after a longer word still ends a sentence that opens as a question', 'What matters is the date. Which would you raise first?', ['What matters is the date.', 'Which would you raise first?']],
    ['a stop after a short word in lower case still ends one', 'Who said no. Which would you raise first?', ['Who said no.', 'Which would you raise first?']],
    ["a month's short form before a digit, in a sentence that does not open as a question", 'Ravi wants this by Dec. 15. What is each side really trying to keep safe here?', ['Ravi wants this by Dec. 15.', 'What is each side really trying to keep safe here?']],
    ["a month's short form not before a digit still ends one", 'We signed in Dec. Who pays?', ['We signed in Dec.', 'Who pays?']],
    ['a question that opens with "And" and an auxiliary', 'The date moves. And would Sec. 2 still apply?', ['The date moves.', 'And would Sec. 2 still apply?']],
    ['a question that opens with "But" and a question word', 'The date moves. But who at Acme Inc. Legal signs?', ['The date moves.', 'But who at Acme Inc. Legal signs?']],
    ['a question that opens with "So" and an auxiliary', 'The date moves. So does Art. 5 still apply?', ['The date moves.', 'So does Art. 5 still apply?']],
    ['a question that opens with "Or" and an auxiliary', 'The date moves. Or would Sec. 4 govern?', ['The date moves.', 'Or would Sec. 4 govern?']],
    ['a statement that opens with "And" is not read as a question', 'And Acme. 5 people signed.', ['And Acme.', '5 people signed.']],
    // The stated misses, pinned as they are today: a sentence that truly ends in "U.S." or in a single capital runs on.
    ['stated miss, as today: a sentence that ends in "U.S." runs on into the next', 'Corvane refuses escrow and hosts only in the U.S. What is each side really trying to keep safe here?', ['Corvane refuses escrow and hosts only in the U.S. What is each side really trying to keep safe here?']],
    ['stated miss, as today: a sentence that ends in a single capital runs on into the next', 'The cap now sits in Exhibit B. Which of those would you raise first?', ['The cap now sits in Exhibit B. Which of those would you raise first?']],
  ])('the split: %s', (_what, text, out) => {
    expect(sentencesOf(text)).toEqual(out);
  });

  test("each of the twelve months' short forms, and \"Sept\", before a digit never ends a sentence", () => {
    for (const m of ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Sept', 'Oct', 'Nov', 'Dec']) {
      expect(sentencesOf(`Ravi wants this by ${m}. 15. Who signs?`), m).toEqual([`Ravi wants this by ${m}. 15.`, 'Who signs?']);
    }
  });

  test('a question with "Corp." and a capital after it has no lead-in', () => {
    const sc = { ask: { name: 'Ravi', role: 'Product Manager', text: 'Can you help?' }, brief: '', facts: [] } as unknown as Scenario;
    expect(leadInStays('Does Brightwater Corp. Legal need to sign?', sc)).toBe(true);
    expect(leadInTells('Does Brightwater Corp. Legal need to sign?', sc)).toEqual([]);
    expect(sentencesOf('Does Brightwater Corp. Legal need to sign?')).toHaveLength(1);
  });

  /** The five lead-ins a large hosted model wrote, each with the ask and the fact texts that decide it, quoted short. */
  const ctx = (askText: string, facts: string[], name = 'Ravi') => ({ ask: { name, role: 'Product Manager', text: askText }, brief: '', facts: facts.map((text) => ({ text })) }) as unknown as Scenario;
  test.each([
    [
      'Ravi wants protection for five years of things going sideways. Which risks could we pin down before signing?',
      ctx("Can you put together what we need in the contract so we're protected if things go sideways with them over those five years?", ['Engineering estimates nine months to swap engines; dispatch would degrade to manual routing in the meantime.']),
      [],
    ],
    [
      'Corvane has said no to escrow, and Ravi wants us protected anyway. Beneath both positions, what is each side really trying to keep safe here?',
      ctx("We're close on the Corvane partnership. Can you put together what we need so we're protected if things go sideways?", ['Corvane refuses code escrow because its models are its core value and its investors forbid deposits.']),
      ['escrow'],
    ],
    [
      'Amara wants a sign-or-push-back answer by Thursday. Before we get to terms, which rules govern this deal?',
      ctx("I need to know if we're good to sign as-is or what we should push back on. I'd like your view by Thursday noon.", ["Ferrowind's quoted rates lapse Friday; our own internal start target is next quarter."], 'Amara'),
      [],
    ],
    [
      'Picture this deal two years in, with something gone badly. Who gets hurt, and how badly?',
      ctx('Ferrowind Security sent their final draft of the three-year consulting agreement.', ['Ferrowind uses a follow-the-sun team, with overnight analysts in two countries outside the US accessing production consoles remotely.']),
      [],
    ],
    [
      'Kenji is treating signature by the 28th as the goal. What is this deal actually supposed to achieve?',
      ctx('Can you take a look at the whole deal and tell me what we need to do to get it signed? I need it executed by the 28th.', ["The 28th is our fiscal quarter close; Kenji's booking target depends on it."], 'Kenji'),
      [],
    ],
  ])('a real lead-in: %s', (question, s, tells) => {
    expect(leadInTells(question, s)).toEqual(tells);
    expect(leadInStays(question, s)).toBe(tells.length === 0);
  });

  test('a lead-in ending "said no." is seen, and tells when its word stands only in a fact', () => {
    const s = ctx("We're close on the Corvane partnership. Can you put together what we need?", ['Corvane refuses code escrow because its models are its core value and its investors forbid deposits.']);
    const q = "Corvane's investors said no. What is each side really trying to keep safe here?";
    expect(leadInTells(q, s)).toEqual(['investors']);
    expect(leadInStays(q, s)).toBe(false);
  });

  test('only the facts\' text is read, not their why; a figure a fact holds tells; two lead-in sentences never stay', () => {
    const s = { ...ctx('Can we sign by Friday?', ['The vendor holds the escrow.']), facts: [{ text: 'The vendor holds the code.', why: 'Without escrow we lose it.' }] } as unknown as Scenario;
    expect(leadInTells('We could ask for escrow. Who holds the code?', s)).toEqual([]);
    expect(leadInTells('The fee is $240,000. Who pays it?', ctx('Can we sign?', ['It pays about $240,000 a year.']))).toEqual(['240000']);
    expect(leadInStays('We could sign. We could wait. Which matters more to the team?', ctx('Can we sign or wait?', []))).toBe(false);
  });

  test('every sentence but the question is lead-in, wherever it stands; a clause before ";" and a question word is one too; ":" and a dash are not', () => {
    const s = ctx("We're close on the Corvane partnership. Can you put together what we need so we're protected if things go sideways?", ['Corvane refuses code escrow because its models are its core value and its investors forbid deposits.']);
    const after = 'What is each side really trying to keep safe here? Corvane has said no to escrow.';
    expect(leadInOf(after)).toEqual({ leadIn: ['Corvane has said no to escrow.'], question: 'What is each side really trying to keep safe here?' });
    expect(leadInTells(after, s)).toEqual(['escrow']);
    expect(leadInStays(after, s)).toBe(false);
    expect(lastSentenceTaken(after)).toBe('What is each side really trying to keep safe here?');
    const joined = 'Corvane will not agree to escrow; what is each side really trying to keep safe here?';
    expect(leadInOf(joined)).toEqual({ leadIn: ['Corvane will not agree to escrow'], question: 'What is each side really trying to keep safe here?' });
    expect(leadInTells(joined, s)).toEqual(['escrow']);
    expect(leadInStays(joined, s)).toBe(false);
    expect(lastSentenceTaken(joined)).toBe('What is each side really trying to keep safe here?');
    // An auxiliary after ";" opens a question too; a clause that tells nothing stays, as one sentence would.
    expect(leadInOf('The date is set; would the team still sign?')).toEqual({ leadIn: ['The date is set'], question: 'Would the team still sign?' });
    expect(leadInStays('We could wait; which matters more to the team?', s)).toBe(true);
    // A ";" before anything else is part of its clause; each ";" before a question word ends a clause of its own.
    expect(leadInOf('We pay; they host; who holds the keys?')).toEqual({ leadIn: ['We pay; they host'], question: 'Who holds the keys?' });
    // A clause before ";" that is itself a question is no lead-in: the sentence is left whole.
    expect(leadInOf('Can we wait; would they sign; who decides?')).toEqual({ leadIn: [], question: 'Can we wait; would they sign; who decides?' });
    expect(leadInStays('Can we wait; would they sign; who decides?', s)).toBe(true);
    const compound = 'What changes if escrow is refused; does the fee move at all?';
    expect(leadInOf(compound)).toEqual({ leadIn: [], question: compound });
    expect(leadInTells(compound, s)).toEqual([]);
    expect(leadInStays(compound, s)).toBe(true);
    expect(leadInOf('Corvane refuses escrow; what changes if it holds; does the fee move?')).toEqual({ leadIn: ['Corvane refuses escrow'], question: 'What changes if it holds; does the fee move?' });
    expect(leadInOf('Who holds the keys; the vendor or us?')).toEqual({ leadIn: [], question: 'Who holds the keys; the vendor or us?' });
    for (const q of ['Corvane will not agree to escrow: what is each side really trying to keep safe here?', 'Corvane will not agree to escrow - so what is each side really trying to keep safe here?']) {
      expect(leadInOf(q)).toEqual({ leadIn: [], question: q });
      expect(leadInStays(q, s)).toBe(true);
    }
  });

  test('the title is told text, as the older rules beside the lead-in rule read it', () => {
    const s = ctx('Can we sign?', ['Corvane refuses code escrow.']);
    const q = 'Escrow is on the table. Who holds the code?';
    expect(leadInTells(q, s)).toEqual(['escrow']);
    expect(leadInTells(q, { ...s, title: 'Source code escrow: Corvane' })).toEqual([]);
    expect(leadInStays(q, { ...s, title: 'Source code escrow: Corvane' })).toBe(true);
    // A figure in the title is told as well.
    const fee = 'The fee is $240,000. Who pays it?';
    expect(leadInTells(fee, ctx('Can we sign?', ['It pays about $240,000 a year.']))).toEqual(['240000']);
    expect(leadInTells(fee, { ...ctx('Can we sign?', ['It pays about $240,000 a year.']), title: 'A $240,000 license' })).toEqual([]);
  });

  test('the last sentence alone is taken only when it ends in a question mark and stands on its own', () => {
    expect(lastSentenceTaken('Corvane said no to escrow. Who carries the risk if the engine stops?')).toBe('Who carries the risk if the engine stops?');
    // "both" with no noun phrase before it leans on what was cut: the outcome for the real "Beneath both positions" lead-in.
    expect(lastSentenceTaken('Corvane has said no to escrow, and Ravi wants us protected anyway. Beneath both positions, what is each side really trying to keep safe here?')).toBeNull();
    expect(lastSentenceTaken('Corvane said no to escrow. Why?')).toBeNull();
    expect(lastSentenceTaken('Corvane said no to escrow. Ravi wants a plan.')).toBeNull();
    expect(lastSentenceTaken('The note says "no escrow." Who carries the risk if the engine stops?')).toBeNull();
    expect(lastSentenceTaken('Suppose Corvane folds. Who carries the risk if the engine stops?')).toBeNull();
    expect(lastSentenceTaken('Who carries the risk if the engine stops?')).toBeNull();
    // A leading clause left in the sentence kept may carry what was cut: as trimTaken refuses it, so is it refused here.
    expect(lastSentenceTaken('Corvane refuses escrow. Without escrow, who carries the risk if the engine stops?')).toBeNull();
    expect(lastSentenceTaken('Corvane refuses escrow. Who carries the risk, and who pays, if the engine stops?')).toBe('Who carries the risk, and who pays, if the engine stops?');
  });

  describe('in the writing', () => {
    const at1 = (question: string): WrittenPoint => ({ ...clone(points[1]), question });
    const run = async (script: ScriptEntry[]) => {
      const attempts: Attempt[] = [];
      const p = new ScriptedProvider(script);
      const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
      return { r, p, attempts: attempts.filter((a) => a.n === 2).map(({ ms: _, ...a }) => a) };
    };

    test('a lead-in that tells is refused with its own line and trimmed on the device to the question, in one call, recorded as a lead-in trim', async () => {
      const q = 'Ingrid plans a trade show around then. Why does the 15th matter to anyone else?';
      expect(stepFindings(situation, [points[0], at1(q)], 1).map((f) => [f.problem, f.says])).toEqual([
        ['points.1.question: holds a sentence besides the question that tells what only a fact holds ("trade", "show")', LEAD_TOLD],
      ]);
      const { r, p, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
      expect(p.calls).toHaveLength(4);
      expect(r.ok && r.value.scenario.points[1].question).toBe('Why does the 15th matter to anyone else?');
      // `failed` holds the lead-in rule's line, never the premise rule's: a record tells the two trims apart.
      expect(attempts).toEqual([{ step: 'point', n: 2, ok: true, problems: [], trimmed: true, failed: [LEAD_TOLD] }]);
      expect(r.ok && r.value.fallbacks).toEqual([{ point: 1, habit: 'why-now', failed: [LEAD_TOLD], how: 'trimmed' }]);
    });

    test('a sentence after a short question is told the same line, which does not say "before"; the trim is refused', async () => {
      expect(leadInOf('Why? Corvane refuses escrow.')).toEqual({ leadIn: ['Corvane refuses escrow.'], question: 'Why?' });
      expect(lastSentenceTaken('Why? Corvane refuses escrow.')).toBeNull();
      const q = 'Why? Ingrid plans a trade show around then.';
      expect(lastSentenceTaken(q)).toBeNull();
      expect(stepFindings(situation, [points[0], at1(q)], 1).map((f) => f.says)).toContain(LEAD_TOLD);
      expect(LEAD_IN_TELLS_SAYS).toBe('a sentence beside the question holds something the ask and the brief do not say; leave that sentence out');
      expect(LEAD_IN_TELLS_SAYS).not.toMatch(/before/);
    });

    test('two lead-in sentences are told with the second line, and a premise trim keeps the premise line: the three lines differ', async () => {
      const two = 'Tidewell wants unlimited liability. The ask is to sign by the 15th. Why does the 15th matter to anyone else?';
      expect(stepFindings(situation, [points[0], at1(two)], 1).map((f) => [f.problem, f.says])).toEqual([
        ['points.1.question: holds 2 sentences besides the question', LEAD_IN_MANY_SAYS],
      ]);
      expect(new Set([LEAD_IN_TELLS_SAYS, LEAD_IN_MANY_SAYS, PREMISE_SAYS, PREMISE_SAYS_PLAIN]).size).toBe(4);
      const { attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(two) }, ...good().slice(3)]);
      expect(attempts).toEqual([{ step: 'point', n: 2, ok: true, problems: [], trimmed: true, failed: [LEAD_IN_MANY_SAYS] }]);
    });

    test('a sentence after the question that tells is a lead-in: refused with the lead-in line and trimmed to the question', async () => {
      const q = 'Why does the 15th matter to anyone else? Ingrid plans a trade show around then.';
      expect(stepFindings(situation, [points[0], at1(q)], 1).map((f) => [f.problem, f.says])).toEqual([
        ['points.1.question: holds a sentence besides the question that tells what only a fact holds ("trade", "show")', LEAD_TOLD],
      ]);
      const { r, attempts } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
      expect(r.ok && r.value.scenario.points[1].question).toBe('Why does the 15th matter to anyone else?');
      expect(attempts).toEqual([{ step: 'point', n: 2, ok: true, problems: [], trimmed: true, failed: [LEAD_TOLD] }]);
    });

    test('two lead-in sentences that tell nothing are trimmed the same way', async () => {
      const q = 'Tidewell wants unlimited liability. The ask is to sign by the 15th. Why does the 15th matter to anyone else?';
      expect(leadInTells(q, assembleScenario(situation, [], plan, ID, 'x'))).toEqual([]);
      const { r } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
      expect(r.ok && r.value.scenario.points[1].question).toBe('Why does the 15th matter to anyone else?');
    });

    test('a lead-in that tells, before a last sentence with a leading clause, is not trimmed but asked for again', async () => {
      const q = 'Ingrid plans a trade show around then. Without the trade show, who would lose most if the 15th slipped?';
      const { r, p, attempts } = await run([...good().slice(0, 2), ...Array.from({ length: 3 }, (): ScriptEntry => ({ purpose: 'generate_point', reply: at1(q) })), ...good().slice(3)]);
      expect(p.calls).toHaveLength(6);
      expect(attempts.every((a) => !a.ok && a.trimmed === undefined)).toBe(true);
      expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([plan.targets[1]]);
    });

    test('one lead-in that tells nothing stays, untouched', async () => {
      const q = 'The ask is to sign by the 15th. Why does that date matter to anyone else?';
      expect(stepProblems(situation, [points[0], at1(q)], 1)).toEqual([]);
      const { r } = await run([...good().slice(0, 2), { purpose: 'generate_point', reply: at1(q) }, ...good().slice(3)]);
      expect(r.ok && r.value.scenario.points[1].question).toBe(q);
      expect(r.ok && r.value.fallbacks).toEqual([]);
    });

    test('a lead-in that tells, before a last sentence that leans on it, is asked for again with the lead-in line', async () => {
      const q = 'Ingrid plans a trade show around then. Beneath both dates, who would lose most if the 15th slipped?';
      const { r, p, attempts } = await run([...good().slice(0, 2), ...Array.from({ length: 3 }, (): ScriptEntry => ({ purpose: 'generate_point', reply: at1(q) })), ...good().slice(3)]);
      expect(p.calls).toHaveLength(6);
      expect(p.calls[3].user.split('\n')).toContain(`- the question: ${LEAD_TOLD}`);
      expect(p.calls[3].user).not.toContain('opens with a premise');
      expect(attempts.every((a) => !a.ok && a.trimmed === undefined)).toBe(true);
      expect(r.ok && r.value.dropped.map((d) => d.target)).toEqual([plan.targets[1]]);
    });
  });

  test('the prompt says it: at most one short sentence before the question, tying it to the ask and telling nothing new', () => {
    const { system } = pointPrompt({ plan, content, situation, index: 0, earlier: [] });
    expect(system).toContain(`It is ${POINT_KEYS.oneQuestion}. ${POINT_KEYS.leadIn}.`);
  });
});

describe('no text says a name is invented (ruling P-4)', () => {
  test('the real brief: the describing word goes and the article is fitted', () => {
    expect(withoutMadeUp('Halverline plans to engage Ferrowind Security, an invented consulting firm, under a three-year consulting services agreement.'))
      .toBe('Halverline plans to engage Ferrowind Security, a consulting firm, under a three-year consulting services agreement.');
  });

  test('"hypothetical" is an ordinary noun here: left as written, and the other describing words are still rewritten', () => {
    expect(MADE_UP_WORDS).not.toContain('hypothetical');
    for (const text of ['Consider the hypothetical I raised earlier.', 'We license to a hypothetical buyer.', 'An hypothetical Acme asked.']) expect(withoutMadeUp(text), text).toBe(text);
    expect([...MADE_UP_WORDS]).toEqual(['invented', 'fictional', 'fictitious', 'made-up', 'made up', 'imaginary']);
    expect(withoutMadeUp('We license to an imaginary buyer and the invented consulting firm Ferrowind.')).toBe('We license to a buyer and the consulting firm Ferrowind.');
  });

  test.each(MADE_UP_WORDS)('"%s", after either article; the describing word in lower case only', (word) => {
    expect(withoutMadeUp(`We license to a ${word} retailer.`)).toBe('We license to a retailer.');
    expect(withoutMadeUp(`We license to an ${word} retailer.`)).toBe('We license to a retailer.');
    expect(withoutMadeUp(`We license to a ${word} insurer.`)).toBe('We license to an insurer.');
    expect(withoutMadeUp(`A ${word} AI startup asked.`)).toBe('An AI startup asked.');
    // In capitals it may be a name, or part of one: left as written.
    expect(withoutMadeUp(`A ${word.toUpperCase()} AI startup asked.`)).toBe(`A ${word.toUpperCase()} AI startup asked.`);
    expect(withoutMadeUp(`An ${word} vendor asked.`)).toBe('A vendor asked.');
    expect(withoutMadeUp(`Ferrowind Security (${word}) asked.`)).toBe('Ferrowind Security asked.');
  });

  test('the article is fitted to the word that follows', () => {
    expect(withoutMadeUp('an invented user group')).toBe('a user group');
    expect(withoutMadeUp('a fictional hourly vendor')).toBe('an hourly vendor');
    expect(withoutMadeUp('a fictional SaaS vendor')).toBe('a SaaS vendor');
    expect(withoutMadeUp('a fictional SDK vendor')).toBe('an SDK vendor');
    expect(withoutMadeUp('a fictional European vendor')).toBe('a European vendor');
    expect(withoutMadeUp('a made up name')).toBe('a name');
    expect(withoutMadeUp('Draw an imaginary line here.')).toBe('Draw a line here.');
    // A number read with a vowel sound takes "an": eight…, eleven, eighteen (and their thousands, millions).
    for (const [n, article] of [['8', 'an'], ['11', 'an'], ['18', 'an'], ['80', 'an'], ['89', 'an'], ['800', 'an'], ['8,000', 'an'], ['11,000', 'an'], ['18000', 'an'], ['8.5', 'an'],
      ['1', 'a'], ['7', 'a'], ['10', 'a'], ['110', 'a'], ['180', 'a'], ['1,100', 'a'], ['90', 'a'], ['111', 'a']] as const) {
      expect(withoutMadeUp(`a fictional ${n}-person firm`), n).toBe(`${article} ${n}-person firm`);
    }
    // The "u" said "you".
    for (const w of ['ubiquitous', 'unanimous', 'unified', 'usual', 'user', 'utility', 'urinal']) expect(withoutMadeUp(`an invented ${w} rule`), w).toBe(`a ${w} rule`);
    for (const w of ['umbrella', 'underwriter', 'upstream']) expect(withoutMadeUp(`a fictional ${w} deal`), w).toBe(`an ${w} deal`);
    // A quoted noun after the describing word.
    expect(withoutMadeUp('Keystone sells an invented "Pro" tier.')).toBe('Keystone sells a "Pro" tier.');
    expect(withoutMadeUp('Keystone sells a fictional “Edge” tier.')).toBe('Keystone sells an “Edge” tier.');
  });

  test('the forms near the one seen: "the" before a name, a comma after the word; and the word after it "and", "or" or "one" is left', () => {
    expect(withoutMadeUp('Halverline engages the invented consulting firm Ferrowind.')).toBe('Halverline engages the consulting firm Ferrowind.');
    expect(withoutMadeUp('The invented consulting firm Ferrowind asked.')).toBe('The consulting firm Ferrowind asked.');
    expect(withoutMadeUp('the fictional Acme')).toBe('the Acme');
    expect(withoutMadeUp('Ferrowind Security, an invented, boutique consulting firm, asked.')).toBe('Ferrowind Security, a boutique consulting firm, asked.');
    expect(withoutMadeUp('Ferrowind Security, an invented , boutique consulting firm')).toBe('Ferrowind Security, a boutique consulting firm');
    // The two the review found garbled: now left as written.
    expect(withoutMadeUp('a fictional and unnamed vendor')).toBe('a fictional and unnamed vendor');
    expect(withoutMadeUp('It is an invented one.')).toBe('It is an invented one.');
    expect(withoutMadeUp('an imaginary or real vendor')).toBe('an imaginary or real vendor');
    // A made-up company whose name holds one of the words, written with its capital: left alone, so the name is written one way.
    expect(withoutMadeUp('We sell an Imaginary Friends Studio license.')).toBe('We sell an Imaginary Friends Studio license.');
    expect(withoutMadeUp('The Imaginary Friends Studio team asked.')).toBe('The Imaginary Friends Studio team asked.');
  });

  test('a sentence about inventions, and other uses of the words, are left alone', () => {
    for (const text of [
      'The patent covers a method invented by the vendor\'s engineers.',
      'Who owns the invention once the work is delivered?',
      'The fee is made up of a base charge and a usage charge.',
      'Ask whether an invention disclosure was filed.',
      'Consider the hypothetical where the vendor fails.',
      'The invented feature belongs to Keystone.',
      'The invented feature was shipped to every customer.',
      'Consider the hypothetical where Keystone fails.',
    ]) expect(withoutMadeUp(text), text).toBe(text);
  });

  test('the situation prompt uses none of the words as a describing word beside a noun, and says to write names as real ones', () => {
    const { system, user } = situationPrompt(plan, content, ID);
    const prompt = `${system}\n${user}`;
    expect(withoutMadeUp(prompt)).toBe(prompt);
    expect(prompt).not.toMatch(/\binvented\b/i);
    expect(prompt).toContain('- You make up every person, company and product, and name no real one; this includes cloud providers and software vendors. Write every name as a real one would be written, and never say in the text that a name is made up.');
    expect(prompt).toContain(`${SITUATION_KEYS.invented}; ${SITUATION_KEYS.vendors}. ${SITUATION_KEYS.namesAsReal}.`);
    const point = pointPrompt({ plan, content, situation, index: 0, earlier: [] });
    expect(`${point.system}\n${point.user}`).not.toMatch(/\binvented\b/i);
    // Nor is the model told it on a re-ask: no line the steps send back says it, the real company's line among them.
    const said = [
      ...SITUATION_ROWS.flatMap((row) => {
        const sit = clone(situation);
        row.edit(sit);
        return situationFindings(sit, row.plan ?? plan, content, ID).map((f) => f.says);
      }),
      ...POINT_ROWS.flatMap((row) => {
        const sit = clone(situation);
        const pts = clone(points);
        row.edit(pts, sit);
        return stepFindings(sit, pts, row.index).map((f) => f.says);
      }),
      ...situationFindings(badSituation(), plan, content, ID).map((f) => f.says),
    ].filter((x): x is string => x !== null);
    expect(REAL_COMPANY_SAYS).toBe("names a real company; make up every company's name");
    expect(said).toContain(REAL_COMPANY_SAYS);
    for (const line of said) expect(line, line).not.toMatch(/\b(?:invented|fictional|fictitious|imaginary)\b/i);
  });

  /** Every string a situation reply holds, with "an invented" put before a word in each. */
  const marked = (): SituationReply => {
    const r = clone(reply);
    const tag = (x: string) => `${x} It came from an invented supplier.`;
    r.ask.text = tag(r.ask.text);
    r.brief = r.brief.replace('Tidewell Cold Chain, a refrigerated', 'Tidewell Cold Chain, an invented refrigerated');
    for (const w of WORDS) r.facts[w] = { ...r.facts[w], question: r.facts[w].question.replace(/\?$/, ' at an invented supplier?'), text: tag(r.facts[w].text), why: tag(r.facts[w].why) };
    r.variant.changed_fact = tag(r.variant.changed_fact);
    r.counterparty = 'Tidewell Cold Chain (invented)';
    return r;
  };
  const LEFT = /\b(?:a|an)\s+(?:invented|fictional|fictitious|made-up|made\s+up|imaginary|hypothetical)\s|\(invented\)/i;

  test('a situation: every field the learner reads is rewritten, the counterparty too, and the attempt records it', async () => {
    const rewritten = situationWithoutMadeUp(marked());
    expect(rewritten.brief).toContain('Tidewell Cold Chain, a refrigerated trucking company');
    expect(rewritten.counterparty).toBe('Tidewell Cold Chain');
    // What the learner reads of the scenario kept: the ask, the brief, each fact's question, text and why, the changed fact, the title.
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: marked() }, ...good().slice(1)]);
    const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sc = r.value.scenario;
    const read = [sc.title, sc.ask.text, sc.brief, ...sc.facts.flatMap((f) => [f.text, f.why]), ...sc.suggestions.map((g) => g.text), sc.variant.changed_fact];
    for (const t of read) expect(t, t).not.toMatch(LEFT);
    expect(sc.ask.text).toContain('It came from a supplier.');
    expect(sc.title).toBe(`${DEAL}: Tidewell Cold Chain`);
    expect(attempts[0]).toMatchObject({ step: 'situation', ok: true, madeUp: true, title: 'counterparty' });
    // A reply with nothing to rewrite is not marked.
    const clean: Attempt[] = [];
    await generateScenario(new ScriptedProvider(good()), plan, content, ID, { onAttempt: (a) => void clean.push(a) });
    for (const a of clean) expect(a.madeUp).toBeUndefined();
  });

  test('a point: its question, its labels and its reveal are rewritten, its notice texts are not read, and the attempt records it', async () => {
    const pt = clone(points[1]);
    pt.question = pt.question.replace('Why that date', 'Why that date for an invented launch');
    pt.key.label = `${pt.key.label} for a fictional launch`;
    pt.reveal = `${pt.reveal} A made-up launch is no reason.`;
    const back = pointWithoutMadeUp(pt);
    expect(back.question).toBe(points[1].question.replace('Why that date', 'Why that date for a launch'));
    expect(back.key.label).toBe(`${points[1].key.label} for a launch`);
    expect(back.reveal).toBe(`${points[1].reveal} A launch is no reason.`);
    expect(back.key.text).toBe(pt.key.text);
    const attempts: Attempt[] = [];
    const r = await generateScenario(new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: pt }, ...good().slice(3)]), plan, content, ID, { onAttempt: (a) => void attempts.push(a) });
    expect(r.ok && r.value.scenario.points[1].question).toBe(back.question);
    expect(attempts.filter((a) => a.n === 2).map(({ ms: _, ...a }) => a)).toEqual([{ step: 'point', n: 2, ok: true, problems: [], madeUp: true }]);
  });
});

describe('one observation is not credited on two questions (ruling P-5)', () => {
  test.each([
    ['Flagged offshore console access as regulatory exposure', 'Flagged offshore console access exposure', true],
    ['Flagged offshore console access as regulatory exposure', 'Flagged offshore console access for review', true],
    ['Flagged offshore console access exposure', 'Flagged offshore console access for review', true],
    ["Recognized the vendor's cash flow needs", "Identified the vendor's immediate cash flow needs", true],
    // The measured miss: three of four words, under the bar.
    ["Identified the seller's pressure to close", "Identified the seller's pressure to exit", false],
    ['Named the claims desk and finance', 'Tied the 15th to the trade show', false],
    ['Evaluated the risk of integration', 'Evaluated the risk of a rushed transition', false],
    // A word in another number is the same word.
    ['Flagged the offshore consoles', 'Flagged offshore console access', true],
  ])('%s | %s: %s', (a, b, repeats) => {
    expect(LABEL_REPEAT_MIN).toBe(0.8);
    expect(labelsRepeat(a, b)).toBe(repeats);
    expect(labelsRepeat(b, a)).toBe(repeats);
  });

  const repeating = (): WrittenPoint[] => {
    const pts = clone(points);
    pts[1].third = { ...pts[1].third!, label: 'Saw that the insurance does not cover the cargo' };
    return pts;
  };

  test('a specific whose label repeats a label on an earlier point is refused, in plain words, naming the earlier label to the developer', () => {
    const found = stepFindings(situation, repeating(), 1).filter((f) => /credited/.test(f.problem));
    // The finding is about the whole notice (ruling R-1): the model is told to replace the specific, label and text.
    expect(found).toEqual([{
      path: 'points.1.notices.2',
      problem: 'points.1.notices.2.label: repeats "Saw that our insurance does not cover cargo", a label of point 1; one observation is credited once',
      says: 'says what "Saw that our insurance does not cover cargo" already credits on an earlier question; write a different specific here, label and text',
    }]);
    expect(feedback(found)).toBe(`${FEEDBACK_HEAD}\n- the third notice: says what "Saw that our insurance does not cover cargo" already credits on an earlier question; write a different specific here, label and text`);
    // A key notice against an earlier specific is compared too.
    const keyed = clone(points);
    keyed[1].key = { ...keyed[1].key, label: 'Saw our insurance does not cover the cargo' };
    expect(stepFindings(situation, keyed, 1).some((f) => f.path === 'points.1.notices.0' && /credited once/.test(f.problem))).toBe(true);
  });

  test('a label equal to an earlier point\'s is told once, by the line that names it; the older line stays for a label equal to one on its own point', () => {
    const pts = clone(points);
    pts[1].third = { ...pts[0].third! };
    const onLabel = (f: Finding) => f.path === 'points.1.notices.2.label' || f.path === 'points.1.notices.2';
    const lines = stepFindings(situation, pts, 1).filter(onLabel);
    expect(lines.map((f) => f.says)).toEqual([`says what "${points[0].third!.label}" already credits on an earlier question; write a different specific here, label and text`]);
    // Equal to one on its own point as well: the older line is not dropped, for it says something the other does not.
    const own = clone(points);
    own[1].second = { ...own[1].second, label: points[0].third!.label };
    own[1].third = { ...own[1].third!, label: points[0].third!.label };
    expect(stepFindings(situation, own, 1).filter(onLabel).map((f) => f.says)).toEqual([
      'repeats a notice written before it',
      `says what "${points[0].third!.label}" already credits on an earlier question; write a different specific here, label and text`,
    ]);
  });

  test('two key notices are never compared: each is its habit\'s own idea', () => {
    const pts = clone(points);
    pts[1].key = { ...pts[1].key, label: 'Named the teams who carry it after the 15th' };
    expect(labelsRepeat(pts[0].key.label, pts[1].key.label)).toBe(true);
    expect(stepFindings(situation, pts, 1).filter((f) => /credited once/.test(f.problem))).toEqual([]);
  });

  /** Point 2 with a third notice of its own, label and text: neither repeats anything before it. */
  const renewed = (): WrittenPoint => ({ ...clone(points[1]), third: { label: 'Asked who signs for Tidewell', text: 'Whoever signs for Tidewell decides whether the 15th can move, so that person is the one to reach.' } });
  const REPEAT_LINE = '- the third notice: says what "Saw that our insurance does not cover cargo" already credits on an earlier question; write a different specific here, label and text';
  const KEPT_LINE = '- the third notice: has a new label over the same text that was refused; write a different specific, label and text';

  test('the refused point is asked for again showing the reply, with the line about the whole notice; a reply with a specific of its own is kept', async () => {
    const pts = repeating();
    const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: pts[1] }, { purpose: 'generate_point', reply: renewed() }, ...good().slice(3)]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    expect(p.calls).toHaveLength(5);
    expect(p.calls[3].user).toContain(`${SHOWN_LEAD}\n${shownPoint(pts[1])}\n${REASK_HEAD}`);
    expect(p.calls[3].user.split('\n')).toContain(REPEAT_LINE);
    // Kept as written, with the facts it relies on read by the device (none here: paid run 3, finding 1).
    if (r.ok) expect(r.value.scenario.points[1].notices[2]).toEqual({ ...renewed().third, relies: [] });
  });

  test('the repeat line fits its cap whole with an 80-character label under any notice: the line ends with its last word', () => {
    const label = `Saw ${'that the cargo cover lapses '.repeat(3)}`.slice(0, 80).trim().padEnd(80, 'x');
    expect(label).toHaveLength(80);
    for (const j of [0, 1, 2]) {
      const line = feedback([{ path: `points.1.notices.${j}`, problem: 'p', says: repeatSays(label) }])!.split('\n')[1];
      expect(line).toBe(`- the ${['first', 'second', 'third'][j]} notice: says what "${label}" already credits on an earlier question; write a different specific here, label and text`);
      expect(line.length - 2).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
    }
    // The second notice's name is the longest of the three: the line is 199 characters there, one under the cap.
    expect(`the second notice: ${repeatSays(label)}`).toHaveLength(199);
  });

  describe('a reply that keeps the refused notice\'s text is refused again (ruling R-1)', () => {
    /** The refused reply with only the third notice's label changed, to one that repeats nothing: the text is the refused one. */
    const relabelled = (): WrittenPoint => ({ ...repeating()[1], third: { ...repeating()[1].third!, label: 'Spotted that losses fall on our own funds' } });

    test('only the label changed: refused again, told plainly that the text was kept; then a new specific is kept', async () => {
      const p = new ScriptedProvider([
        ...good().slice(0, 2),
        { purpose: 'generate_point', reply: repeating()[1] },
        { purpose: 'generate_point', reply: relabelled() },
        { purpose: 'generate_point', reply: renewed() },
        ...good().slice(3),
      ]);
      const attempts: Attempt[] = [];
      const r = await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
      expect(r.ok).toBe(true);
      expect(p.calls).toHaveLength(6);
      // The relabelled reply passes every other rule: it is refused for the kept text alone.
      expect(stepFindings(situation, [points[0], relabelled()], 1)).toEqual([]);
      const second = attempts.filter((a) => a.step === 'point' && a.n === 2);
      expect(second.map((a) => a.ok)).toEqual([false, false, true]);
      expect(second[1].problems).toEqual(['points.1.notices.2.text: keeps the text of a notice refused as a repeat in an earlier reply for this point']);
      expect(p.calls[4].user.split('\n')).toContain(KEPT_LINE);
      expect(p.calls[4].user.split('\n')).not.toContain(REPEAT_LINE);
    });

    test('the kept text is found in any notice, case, spacing and punctuation aside', async () => {
      const moved: WrittenPoint = { ...relabelled(), second: { label: 'Spotted that losses fall on our own funds', text: `  ${repeating()[1].third!.text.toUpperCase().replace(/[.,]/g, '')}  ` }, third: renewed().third };
      const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: repeating()[1] }, { purpose: 'generate_point', reply: moved }, { purpose: 'generate_point', reply: renewed() }, ...good().slice(3)]);
      const r = await generateScenario(p, plan, content, ID);
      expect(r.ok).toBe(true);
      expect(p.calls).toHaveLength(6);
      expect(p.calls[4].user.split('\n')).toContain('- the second notice: has a new label over the same text that was refused; write a different specific, label and text');
    });

    test('the refused reply sent back unchanged is told the repeat line alone: its label was not changed, so the kept-text line would be untrue', async () => {
      const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: repeating()[1] }, { purpose: 'generate_point', reply: repeating()[1] }, { purpose: 'generate_point', reply: renewed() }, ...good().slice(3)]);
      const r = await generateScenario(p, plan, content, ID);
      expect(r.ok).toBe(true);
      expect(p.calls).toHaveLength(6);
      expect(p.calls[4].user.split('\n')).toContain(REPEAT_LINE);
      expect(p.calls[4].user.split('\n')).not.toContain(KEPT_LINE);
    });

    test('the text and label of the refused notice both back, another notice reworded: the repeat line alone, never the kept-text line', async () => {
      const again: WrittenPoint = { ...repeating()[1], second: { ...repeating()[1].second, text: `${repeating()[1].second.text} The cover has a hole.` } };
      const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: repeating()[1] }, { purpose: 'generate_point', reply: again }, { purpose: 'generate_point', reply: renewed() }, ...good().slice(3)]);
      const r = await generateScenario(p, plan, content, ID);
      expect(r.ok).toBe(true);
      expect(p.calls).toHaveLength(6);
      expect(p.calls[4].user.split('\n')).toContain(REPEAT_LINE);
      expect(p.calls[4].user.split('\n')).not.toContain(KEPT_LINE);
      expect(p.calls[4].user).not.toContain('has a new label over the same text');
    });

    test('the kept-text line fits its cap whole under each notice, and reads one way', () => {
      for (const j of [0, 1, 2]) {
        const line = feedback([{ path: `points.1.notices.${j}`, problem: 'p', says: KEPT_REFUSED_SAYS }])!.split('\n')[1];
        expect(line.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
        expect(line.endsWith(KEPT_REFUSED_SAYS)).toBe(true);
      }
      expect(KEPT_REFUSED_SAYS).toBe('has a new label over the same text that was refused; write a different specific, label and text');
    });

    test('label and text changed: accepted on the first re-ask', async () => {
      const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: repeating()[1] }, { purpose: 'generate_point', reply: renewed() }, ...good().slice(3)]);
      const r = await generateScenario(p, plan, content, ID);
      expect(r.ok).toBe(true);
      expect(p.calls).toHaveLength(5);
    });

    test('the memory stays with its point: the next point may hold that text under a label of its own', async () => {
      // Point 3 carries point 2's refused text under a fresh label. Point 2 was kept with a new specific, so nothing before point 3 holds it.
      const third: WrittenPoint = { ...clone(points[2]), third: { label: 'Spotted that losses fall on our own funds', text: repeating()[1].third!.text } };
      expect(stepFindings(situation, [points[0], renewed(), third], 2)).toEqual([]);
      const p = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: repeating()[1] }, { purpose: 'generate_point', reply: renewed() }, { purpose: 'generate_point', reply: third }]);
      const r = await generateScenario(p, plan, content, ID);
      expect(r.ok).toBe(true);
      expect(p.calls).toHaveLength(5);
    });

    test('the memory stays with its scenario: the next scenario may write the relabelled reply first time', async () => {
      const first = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: repeating()[1] }, { purpose: 'generate_point', reply: renewed() }, ...good().slice(3)]);
      expect((await generateScenario(first, plan, content, ID)).ok).toBe(true);
      const next = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: relabelled() }, ...good().slice(3)]);
      expect((await generateScenario(next, plan, content, ID)).ok).toBe(true);
      expect(next.calls).toHaveLength(4);
    });
  });

  test('no point prompt holds the labels earlier points credit, on the first ask or a re-ask: the list backfired (a model copied from it; ruling P-5b)', async () => {
    const p = new ScriptedProvider(good());
    await generateScenario(p, plan, content, ID);
    const labels = points.flatMap((x) => [x.key.label, x.second.label, x.third!.label]);
    for (const call of p.calls.slice(1)) {
      for (const l of labels) expect(`${call.system}\n${call.user}`).not.toContain(l);
      expect(`${call.system}\n${call.user}`).not.toMatch(/already credit/i);
    }
    // A re-ask after a repeat shows the reply and the line that names the label, and still no list.
    const q = new ScriptedProvider([...good().slice(0, 2), { purpose: 'generate_point', reply: repeating()[1] }, ...good().slice(2)]);
    await generateScenario(q, plan, content, ID);
    expect(q.calls[3].user).not.toContain('Labels earlier points');
    expect(q.calls[3].user.split(REASK_HEAD)[0]).not.toContain(points[0].third!.label);
  });

  test('the point slot is the angle and the questions already asked, and nothing else: it fits its own room', () => {
    const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;
    for (const n of [0, 1, 2, 5]) {
      const earlier = Array.from({ length: n }, (_, j) => `${j} ${'q'.repeat(296)}`);
      const pp = pointPrompt({ plan, content, situation, index: 2, earlier });
      const slot = pp.user.split('\n\nPOINT\n')[1];
      expect(slot.length).toBeLessThanOrEqual(capOf('point'));
      expect(slot.split('\n')[0]).toBe(`${POINT_KEYS.angle}${LENS_LINE[plan.lenses[2]]}.`);
      expect(slot.split('\n').length).toBe(n === 0 ? 1 : 2 + n);
    }
  });
});

describe('a brief or an ask that stops in the middle of a sentence is asked for again, shorter', () => {
  const at = (brief: string, ask = reply.ask.text) => situationFrom({ ...clone(reply), brief, ask: { text: ask } }, colleague, DEAL).situation;
  const cut = `${reply.brief.slice(0, -1)} and the routing service`;
  const unfinished = (s: Situation) => situationFindings(s, plan, content, ID).filter((f) => f.says === UNFINISHED_SAYS);

  test('a brief or an ask that does not end at the end of a sentence is refused, each for itself', () => {
    expect(unfinished(at(cut)).map((f) => f.problem)).toEqual([`brief: ${UNFINISHED_SAYS}`]);
    const askCut = 'Can we find a way to make this work by EOD';
    expect(unfinished(at(reply.brief, askCut)).map((f) => f.problem)).toEqual([`ask.text: ${UNFINISHED_SAYS}`]);
    expect(unfinished(at(cut, askCut)).map((f) => f.path)).toEqual(['brief', 'ask.text']);
    // Each told to the model as a line of its own, in the existing form of such feedback.
    expect(feedback(unfinished(at(cut, askCut)))).toBe([FEEDBACK_HEAD, `- the brief: ${UNFINISHED_SAYS}`, `- the ask's text: ${UNFINISHED_SAYS}`].join('\n'));
    expect(UNFINISHED_SAYS).toBe('stops in the middle of a sentence; write it shorter, and end it on a complete sentence');
  });

  test('a sentence ends at a full stop, a question mark or an exclamation mark, or one of those followed by a closing quotation mark or bracket', () => {
    for (const end of ['.', '?', '!', '."', '.”', ".'", '.’', '?)', '.]', '!")']) {
      expect(unfinished(at(`${reply.brief.slice(0, -1)}${end}`, `Can we sign by the 15th${end}`)), end).toEqual([]);
    }
    for (const end of ['', ',', ':', ';', ' -', '…', ' (see below']) {
      expect(unfinished(at(`${reply.brief.slice(0, -1)}${end}`)).length, JSON.stringify(end)).toBe(1);
    }
    // The fixture's own brief and ask end soundly.
    expect(unfinished(at(reply.brief))).toEqual([]);
  });

  test("an ask that signs off after its last sentence with the colleague's own first name is not refused; any other short tail is", () => {
    const name = colleague.name;
    for (const tail of [`Thanks, ${name}`, `Best, ${name}`, `- ${name}`, `Thanks so much, ${name}`]) expect(unfinished(at(reply.brief, `${reply.ask.text} ${tail}`)), tail).toEqual([]);
    for (const tail of ['Thanks, Morgan', `Thanks so much and talk soon, ${name}`, 'Can we find a way to make this work by EOD', `${name}, can we sign by EOD`]) {
      expect(unfinished(at(reply.brief, `${reply.ask.text} ${tail}`)).map((f) => f.path), tail).toEqual(['ask.text']);
    }
    // A brief never signs off: the same tail there is refused.
    expect(unfinished(at(`${reply.brief} Thanks, ${name}`)).map((f) => f.path)).toEqual(['brief']);
  });

  test('a situation whose brief stops mid-sentence is asked for again with the line, and the reply that ends soundly is kept', async () => {
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { ...clone(reply), brief: cut } }, ...good()]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    expect(p.calls[0].user).not.toContain(UNFINISHED_SAYS);
    expect(p.calls[1].purpose).toBe('generate_scenario');
    expect(p.calls[1].user).toContain(`- the brief: ${UNFINISHED_SAYS}`);
    expect(r.ok && r.value.scenario.brief).toBe(reply.brief);
  });
});
