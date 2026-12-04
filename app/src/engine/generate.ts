import type { Dimension, Flip } from '@/content/context-poles';
import { depthEntriesOf, keepsSomething } from '@/content/depth';
import type { PointKind } from '@/content/depth';
import type { Content } from '@/content/load';
import { PointDepthSchema } from '@/content/schema';
import type { QuestionWord, Scenario } from '@/content/schema';
import { assemble, BudgetError, CHARS_PER_TOKEN, roomOf, SLOTS, trimModelText } from '@/engine/budget';
import { castOf, earlierOf } from '@/engine/look-alike';
import type { Cast } from '@/engine/look-alike';
import type { Lend, Slot } from '@/engine/budget';
import { CONTEXT_SAYS } from '@/engine/context';
import {
  anchorChoice, anchorLine, CALL_MAX, deviceQuestionExempt, fieldName, LESS_REVEAL_MAX, INSTEAD_SAYS_MAX, STATEMENT_MAX, statementCall, statementWhen, generatedProblems, BEFORE_SHOWN_CHECKS_ON, beforeShownFindings, isLeadIn, keptRefusedFindings, lastSentenceTaken, pointFindings, pointNotMattering, isPremiseSays, pointProblems, refusedRepeatTexts, sentencesOf, shownStems, situationFindings, situationProblems, stemMeant,
  pointsBackWordsOf, reliedOn, trimTaken, withoutMadeUp, withRelied,
} from '@/engine/generate-checks';
import type { AnchorChoice, Finding } from '@/engine/generate-checks';
import {
  assembleScenario, colleagueFor, CONTRAST_QUESTION, contrastPoint, COUNTERPARTY_MAX, decidingAsMost, decidingFact, decidingFactId, GivenSituationSchema, lessTarget, notContradicted, shownDimensions,
  QUESTION_MAX, REVEAL_MAX, SITUATION_LIMITS, situationFrom, situationPath, SituationSchema, statementProse, NOT_CARRIED, notCarriedDimensions, TITLE_FALLBACK_FORM, TITLE_FORM, tidy, titleFor, turnedSaid, withoutSecondLook, turnedSaidWhereLess, variantOf, WORDS, withColleague, WrittenPointSchema,
} from '@/engine/generate-shape';
import type { Colleague, Situation, SituationReply, TitleForm, WrittenPoint } from '@/engine/generate-shape';
import type { GeneratePlan, Target } from '@/engine/picker';
import { depthBlockOf } from '@/engine/less-point';
import { FIT_MAX_TOKENS, fitChoice, fitDue, fitOffer, fitParts, fitProblems, FitDealSchema, FitSchema, withCarriedFit, withFit } from '@/engine/fit';
import type { FitReply, FitReport } from '@/engine/fit';
import { fit } from '@/engine/prompts';
import { KINDS, LENS_LINE } from '@/engine/variety';
import { lensesWithoutDepthOnLess } from '@/engine/picker';
import type { Lens } from '@/engine/variety';
import { shortenReply, targetOf, textAt, wordsOf } from '@/engine/shorten';
import type { Describe, ShortenItem, Shortening } from '@/engine/shorten';
import { structuredWithRetry } from '@/provider/retry';
import { OTHER_SCRIPT_PROBLEM } from '@/engine/script-check';
import { reviewPass, situationText as situationAsRead } from '@/engine/review';
import type { ReviewReport } from '@/engine/review';
import { clashCheck } from '@/engine/clash';
import type { ClashReport, RewriteResult } from '@/engine/clash';
import { ORCHESTRATION } from '@/config/thresholds';
import type { CallResult, FailReason, Provider, ReAskReason, ReplyIssue, StructuredRequest } from '@/provider/types';

export {
  anchorChoice, anchorLine, assembleScenario, colleagueFor, CONTRAST_QUESTION, contrastPoint, COUNTERPARTY_MAX, decidingFactId, fieldName, generatedProblems, pointFindings, pointProblems,
  situationFindings, situationFrom, GivenSituationSchema, situationPath, situationProblems, SituationSchema, TITLE_FALLBACK_FORM, TITLE_FORM, titleFor, variantOf, withColleague,
  WrittenPointSchema,
};
export type { AnchorChoice, ClashReport, Colleague, Finding, FitReport, ReviewReport, Situation, SituationReply, TitleForm, WrittenPoint };

/**
 * Writing a scenario, in steps: one structured call writes the situation, then one short call per
 * point writes that point from its habit card's own questions. The device checks each step as it
 * comes and the whole at the end (engine/generate-checks.ts). Nothing here is stored and nothing
 * reads the learner's history.
 */

/** Starting values, to be measured on real models. */
export const SITUATION_MAX_TOKENS = 1400;
export const POINT_MAX_TOKENS = 600;
/** The longest one call may take: writing is slower on a local model than the usual call limit allows. */
export const GENERATE_TIMEOUT_MS = 300_000;

const cap = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;
/** `fit` with room for at least the ellipsis, whatever is left. */
const cut = (s: string, max: number) => fit(s.trim(), Math.max(1, max));

/** Short, stable phrases of the situation's rules, so a test can pin that its prompt carries each. */
export const SITUATION_KEYS = {
  frame: 'the learner is product counsel at a company you make up',
  colleague: 'The colleague who asks is ',
  roleFits: 'Write a situation in which this person, in this role, is the one who would bring this to counsel',
  briefColleague: 'The brief refers to the colleague by the given first name or by the given role, and to no other person as the one who asks',
  askOnly: "The colleague's message says what they want and any deadline they are working to",
  noReasons: 'It gives no reasons: not what the deadline is for, not who else is involved, not what the other side really wants',
  reasonsAreFacts: 'Those are for the learner to find out, and belong in the facts',
  briefNoReasons: 'The brief does not say them either',
  we: '"We" and "our" mean that company',
  counterparty: 'another company you make up, with a name',
  companyName: '"company" is the name of the learner\'s company, exactly as the brief writes it',
  counterpartyName: '"counterparty" is the other side\'s name, exactly as the brief writes it',
  first: "The brief's first sentence says who the learner is and what the company does",
  describes: 'The brief says who the learner is, what the company does and what has happened',
  noInstruction: 'never tells the learner what to do, look for, consider or decide',
  noFacts: 'states none of the six facts',
  habits: 'the situation must leave room for each of these; never mention them, and never tell the reader to do them',
  noPoints: 'Do not write the points',
  facts: 'One fact per question word',
  factQuestion: 'the question a counsel would ask to learn it',
  most: '"most" names the one that matters most',
  hidden: 'The right approach depends on things the ask does not say',
  leverage: 'which side holds the leverage and why',
  paths: 'what the main paths would likely lead to',
  twoChange: 'At least two facts change what a good answer is',
  mostHidden: 'not given away by the ask or the brief',
  changedFact: 'one sentence stating the new fact, as it would now be true',
  stillHolds: 'say whether the good answer survives it',
  invented: 'You make up every person, company and product, and name no real one',
  namesAsReal: 'Write every name as a real one would be written, and never say in the text that a name is made up',
  vendors: 'this includes cloud providers and software vendors',
  us: 'United States practice and spelling',
  noWrong: 'Never use the words "wrong" or "incorrect"',
  differs: 'It differs in one thing',
} as const;

/**
 * Short, stable phrases of what a situation prompt says of the plan's context (orchestration by context), so a test can pin that a
 * prompt carries each one its path uses. None is in the prompt of a plan with no context.
 */
export const CONTEXT_KEYS = {
  context: 'These are true of the situation',
  shown: "the brief shows each as a plain circumstance, in the situation's own terms, never saying what follows from it",
  // The three that name the fact the app chose hold {word}, where its question word goes (`withKey`).
  shownAsFact: 'The brief and the colleague\'s message do not show them: one fact tells them, the "{word}" fact, with the question a counsel would ask to learn it',
  notContradicted: 'These are true as well. Do not state them; write nothing that contradicts them',
  statement: 'Build the situation so that this is also true of it',
  onlyFromFact: 'and so that the learner learns it only from the "{word}" fact',
  changedTo: 'The changed fact is this, said in one sentence as it would now be true of this situation',
  deciding: 'The "{word}" fact is the one that tells everything SCENARIO keeps out of the brief and the colleague\'s message',
  // After the statement's words, on the 'fact' path: the named fact says the circumstance in this deal's terms.
  inThisDeal: 'The "{word}" fact says that circumstance as it shows up in this deal, in this deal\'s own terms (its people, its product, its dates), not in the general words of the statement.',
  // On the 'fact' path, where the circumstance comes from a dimension: what the brief and the message must not carry (`NOT_CARRIED`), then a full stop.
  notCarried: "The brief and the colleague's message carry ",
} as const;

/**
 * The line that says what the brief and the message must not carry: the row of every dimension the situation shows by a fact
 * (`notCarriedDimensions`), each as `NOT_CARRIED` has it, joined with semicolons (a row holds commas of its own); null where the plan has none.
 */
const notCarriedLine = (plan: GeneratePlan): string | null => {
  const rows = notCarriedDimensions(plan).map((d) => NOT_CARRIED[d]);
  if (rows.length === 0) return null;
  return `${CONTEXT_KEYS.notCarried}${rows.join('; ')}.`;
};

/**
 * The line of the situation's role that tells the writer the call at the plan's "do less" point (`statementCall`): the call, then, only for a
 * concede that asks nothing of the other side (`asksNothingOfTheOtherSide`), that nothing is asked for, then that the reply's good points and
 * the facts' reasons agree with it and the brief and the message do not state it. Null on a plan with no such point, and on one with no
 * context (none exists in production: a "do less" target is picked with its context).
 */
const callLine = (told: { call: string; asksNothing: boolean } | null, habit: string | null = null): string | null =>
  told === null ? null
    : `At the point this situation is built for, counsel's call${habit === null ? '' : ` about the habit "${habit}"`} is: ${told.call}.${told.asksNothing ? ' Nothing is asked for.' : ''} The good points, each fact's reason and the changed fact's reason agree with it. The brief and the colleague's message do not state it.`;

/** A CONTEXT_KEYS phrase that names the fact the app chose, with that fact's question word in it. */
export const withKey = (key: string, word: QuestionWord) => key.replace('{word}', word);

/** Short, stable phrases of a point's rules and of how its prompt introduces each part. */
export const POINT_KEYS = {
  stems: 'Ways an experienced counsel asks this; shape your question from one of them, fitted to this situation',
  misses: 'your question must not repeat these, and no label may appear in them',
  earlier: 'ask something different from these',
  angle: 'Angle for the question: ',
  habitThinking: "asks the learner to do this habit's thinking about this situation",
  oneQuestion: "one question, in the mentor's voice, in plain words",
  leadIn: 'At most one short sentence may come before it, only to tie it to what the colleague asked, and that sentence holds nothing the ask and the brief do not say',
  lens: 'The angle only tilts which side of the situation the question looks at',
  lensFit: 'If the angle does not fit this habit, leave the angle out',
  onlySituation: 'Use only what the situation says',
  nothingNew: 'Do not bring in a person, team, company, product or date that the situation does not mention',
  notAnswered: 'The learner has not written anything yet',
  noFact: 'It never states any of the six facts or what the key notice names',
  key: 'is the idea this habit calls for here',
  further: 'further specifics a strong answer also shows',
  label: 'a complete phrase of three to eight words, in the past tense, that names the thing they noticed or did',
  labels: 'Labels differ from each other, are not questions, never end with an ellipsis, and do not appear in the question',
  reveal: 'what this situation called for at this point and why',
  noWrong: 'Never the words "wrong" or "incorrect"',
  invented: 'Name no real company, product or person',
  written: 'The question at this point is already written, and the app puts it in place of whatever you write as "question"',
} as const;


/** A limit as the writing prompts state it where it overran most (Task 46): the characters, and the same length in words beside them. */
const withWords = (limit: number): string => `at most ${limit} characters (about ${wordsOf(limit)} words)`;

/** A limit told as an aim in words beside the limit in characters (Task 49), as the reveal's is: the aim is the limit's target (`targetOf`) in words. */
const aimedWords = (limit: number): string => `aim for about ${wordsOf(targetOf(limit))} words; never more than ${limit} characters`;

/**
 * What a fact marked as not mattering ("matters": false) means, as the design session gave it (R-BJ): the same words on every plan, a "do less"
 * plan included. The prompt held no other sentence that defined the mark, so none was replaced.
 */
export const NOT_MATTERING = 'A fact that supports or explains what counsel should do here is never marked as not mattering.';

/**
 * The situation's reply shape. `aims`: how many of a fact's two long texts are told as an aim beside the limit (Task 49): 2 the fact's text and its
 * reason, 1 its text only, 0 neither (each told in words beside the limit, as before). Each aim is 15 characters longer than the words it replaces;
 * `situationRole` gives the most that leaves the role in its room.
 */
const situationShape = (aims: 0 | 1 | 2): string => [
  "You write the situation of one training scenario for a lawyer learning to advise on technology deals: a short case, a colleague's message, and six facts the learner can ask about. The scenario's points are written later, one at a time. An app checks what you write before anyone reads it.",
  'Reply with JSON only, in exactly this shape:',
  '{ "company": "<the learner\'s company\'s name, exactly as the brief writes it>",',
  '  "counterparty": "<the other side\'s name, exactly as the brief writes it>",',
  '  "sizing": { "stakes": 0-3, "complexity": 0-3, "reversibility": 0-3, "time": 0-3 },',
  `  "ask": { "text": "<the colleague's message, at most ${SITUATION_LIMITS.ask} characters>" },`,
  `  "brief": "<the situation, as the learner sees it, ${withWords(SITUATION_LIMITS.brief)}>",`,
  '  "facts": { "who": F, "what": F, "when": F, "where": F, "why": F, "how": F },',
  '  "most": "<the question word of the one fact that matters most>",',
  `  "advise": { "audience": "<who the learner's reply is for, at most ${SITUATION_LIMITS.audience} characters>", "good_points": ["<what a good reply does, ${withWords(SITUATION_LIMITS.goodPoint)}>", 2 to 4 in all] },`,
  `  "variant": { "changed_fact": "<one sentence stating the new fact, at most ${SITUATION_LIMITS.changedFact} characters>", "still_holds": true | false, "why": "<why, ${withWords(SITUATION_LIMITS.variantWhy)}>" } }`,
  `F is { "question": "<the question a counsel would ask to learn this fact, at most ${SITUATION_LIMITS.factQuestion} characters>", "text": "<the fact, ${aims >= 1 ? aimedWords(SITUATION_LIMITS.factText) : withWords(SITUATION_LIMITS.factText)}>", "matters": true | false, "why": "<why it matters here, or why it does not, ${aims >= 2 ? aimedWords(SITUATION_LIMITS.factWhy) : withWords(SITUATION_LIMITS.factWhy)}>", "who_knows": "<who would know it, ${withWords(SITUATION_LIMITS.whoKnows)}>" }.`,
  'Sizing runs from 0 (none) to 3 (high): how much is at stake, how tangled the matter is, how hard the outcome would be to undo, and how pressing the time is.',
].join('\n');

/**
 * The role where a fact tells what decides the situation: the same reply shape as any other plan, and one line saying which fact
 * the app chose (`decidingFact`). The writer is told, not asked: the reply carries no word for it.
 */
const decidingRole = (word: QuestionWord, aims: 0 | 1 | 2) => situationShape(aims).concat(`\n${withKey(CONTEXT_KEYS.deciding, word)}; the app marks it as the one that matters most, so "most" is "${word}".`);

/**
 * The situation's rules. Of a look-alike that keeps its cast (`cast`), the clauses that make up the company, the other side, the colleague
 * and every person say instead (CAST_RULE_KEYS) that these are the earlier situation's, and that any other person, company or product is
 * the earlier text's or, where it names none, made up; every other clause is the same, so the rules of any other plan are what they were.
 */
const situationRules = (cast: Cast | null = null) => [
  'Rules:',
  cast === null
    ? `- The frame: ${SITUATION_KEYS.frame}, called "you" in the brief. ${SITUATION_KEYS.we}. The other side is ${SITUATION_KEYS.counterparty}. ${SITUATION_KEYS.first}.`
    : `- The frame: ${CAST_RULE_KEYS.frame.replace('{company}', () => `"${cast.company}"`)}, called "you" in the brief. ${SITUATION_KEYS.we}. ${CAST_RULE_KEYS.other.replace('{other}', () => `"${cast.otherSide}"`)}. ${CAST_RULE_KEYS.colleague.replace('{name}', () => cast.colleague.name).replace('{role}', () => cast.colleague.role)}. ${SITUATION_KEYS.first}.`,
  `- ${SITUATION_KEYS.describes}. It ${SITUATION_KEYS.noInstruction}, and it ${SITUATION_KEYS.noFacts}. ${SITUATION_KEYS.noPoints}.`,
  `- ${SITUATION_KEYS.briefColleague}.`,
  `- ${SITUATION_KEYS.companyName}.`,
  `- ${SITUATION_KEYS.counterpartyName}.`,
  `- ${SITUATION_KEYS.askOnly}. ${SITUATION_KEYS.noReasons}. ${SITUATION_KEYS.reasonsAreFacts}. ${SITUATION_KEYS.briefNoReasons}.`,
  `- ${SITUATION_KEYS.facts}, each with ${SITUATION_KEYS.factQuestion}, why it matters here or does not, and who would know. ${SITUATION_KEYS.most}.`,
  `- ${NOT_MATTERING}`,
  `- ${SITUATION_KEYS.hidden}. Between them the facts cover the context, what each side wants, ${SITUATION_KEYS.leverage}, and ${SITUATION_KEYS.paths}.`,
  `- ${SITUATION_KEYS.twoChange}. The fact named in "most" is one of them, and it is ${SITUATION_KEYS.mostHidden}.`,
  `- "changed_fact" is ${SITUATION_KEYS.changedFact}. "still_holds" and "why" ${SITUATION_KEYS.stillHolds}, and why.`,
  `- ${cast === null ? SITUATION_KEYS.invented : CAST_RULE_KEYS.invented}; ${SITUATION_KEYS.vendors}. ${SITUATION_KEYS.namesAsReal}.`,
  `- Use ${SITUATION_KEYS.us}. ${SITUATION_KEYS.noWrong}.`,
].join('\n');
const SITUATION_RULES = situationRules();

// 720 before the "not mattering" rule (97 characters, R-BJ) joined the situation's rules: the excerpt gave that room up, so a look-alike that does not keep its cast has the spare it had.
const CONTRAST_MAX = 623;

/**
 * The sentence that builds the situation on the anchor's own trigger: one of its card's `when_to_use`
 * lines, word for word as measured. It follows the colleague's line. The device refuses an ask or a brief
 * that shares six words in a row with the line (generate-checks.ts); a paraphrase of the line, and a role in
 * it that collides with the side the plan gave the learner's company, were each seen once in six real
 * replies and cannot be checked on the device.
 */
const anchorSentence = (line: string, alone = true) => ` Build the situation so that this is true of it: "${line}"${alone ? NOT_SAID_ONE : ''}`;
/** What follows the line the situation is built on: the colleague does not say it. */
const NOT_SAID_ONE =
  ' The colleague does not say so and the brief does not point it out: the colleague asks for what a business person in that position would ask for, and the message is about that situation as a whole, not about one clause or one legal topic.';
/**
 * The same, said once after the second of two such lines (the anchor's and a "do less" statement's), worded for both (ruling R-E):
 * on the 'fact' path only, where neither is in the brief.
 */
const NOT_SAID_BOTH =
  ' The colleague does not say either and the brief does not point either out: the colleague asks for what a business person in that position would ask for, and the message is about that situation as a whole, not about one clause or one legal topic.';

/** After the statement on the 'brief' path, where the brief shows the circumstances it turns on: in plain circumstances only. */
const SHOWN_PLAINLY = ' The colleague does not say it, and the brief shows it only through plain circumstances, never as a conclusion.';

const says = (d: Dimension, plan: GeneratePlan) => (CONTEXT_SAYS[d] as Record<string, string>)[plan.context![d]];

/** The contrast block's line on a look-alike: the one fact that differs from the earlier scenario, and where the learner meets it. */
const differsLine = (flip: Flip, byAsking: boolean) =>
  `${SITUATION_KEYS.differs}, ${byAsking ? 'which the learner learns only by asking' : 'which the brief shows'}: ${(CONTEXT_SAYS[flip.dimension] as Record<string, string>)[flip.to]}`;

/**
 * What a situation prompt says of the plan's context, after the colleague's line (none with no context): the dimensions shown (by
 * the brief, or each told only by a fact: `situationPath`), the rest as not contradicted, the "do less" statement to build on, and
 * the changed fact the code set (`variantOf`). `when`: the statement's words; `anchored`: the anchor's line is in the prompt, so on
 * the 'fact' path the sentence about the colleague is said once, here, for both.
 */
function contextLines(plan: GeneratePlan, when: string | null, anchored: boolean, content: Pick<Content, 'depth'>, kept = false): string[] {
  const path = situationPath(plan);
  if (path === null) return [];
  const shown = shownDimensions(plan);
  // On the 'fact' path the app has named the fact (`decidingFact`: never null there), and the writer is told which it is.
  const word = decidingFact(plan);
  const head = path === 'fact' && word !== null ? `${CONTEXT_KEYS.context}. ${withKey(CONTEXT_KEYS.shownAsFact, word)}:` : `${CONTEXT_KEYS.context} and ${CONTEXT_KEYS.shown}:`;
  // Each line keeps its own sentence about the colleague on the 'brief' path; on the 'fact' path it is said once, after the second.
  const tail = path === 'brief' ? SHOWN_PLAINLY : anchored ? NOT_SAID_BOTH : NOT_SAID_ONE;
  const statement = path === 'fact' && word !== null ? `${CONTEXT_KEYS.statement}, ${withKey(CONTEXT_KEYS.onlyFromFact, word)}` : CONTEXT_KEYS.statement;
  return [
    ...(shown.length > 0 ? [head, ...shown.map((d) => `- ${says(d, plan)}`)] : []),
    `${CONTEXT_KEYS.notContradicted}:`,
    ...notContradicted(plan).map((d) => `- ${says(d, plan)}`),
    ...(when === null ? [] : [`${statement}: "${when}"${tail}`]),
    ...(when === null || path !== 'fact' || word === null ? [] : [withKey(CONTEXT_KEYS.inThisDeal, word)]),
    // Not on a look-alike that keeps its cast: the writer is there told to keep every other sentence of the earlier text, and a row that
    // forbids a date or an amount would forbid one the earlier text holds and the writer keeps. The lines of `earlierBlock` that say what
    // is left out cover the circumstance. A turned fact with no cast keeps the row: the named fact tells it, so the brief must not.
    ...(path !== 'fact' || kept || notCarriedLine(plan) === null ? [] : [notCarriedLine(plan)!]),
    // On a look-alike that keeps its cast the changed fact is told after the earlier situation (`whatIfLine`), not here.
    ...(kept ? [] : changedFactLine(plan, content)),
  ];
}

/**
 * The reply's changed fact (the "variant"), set by the code (`variantOf`): the habit's statements decide the pole where the plan has no
 * flip, so the changed fact turns to the pole its look-alike would turn it to. None where the variant is the model's.
 */
function changedFact(plan: GeneratePlan, content: Pick<Content, 'depth'>): { dimension: Dimension; to: string } | null {
  const habit = lessTarget(plan)?.habit;
  return variantOf(plan, habit === undefined ? [] : depthEntriesOf(content.depth(), habit));
}
const changedFactLine = (plan: GeneratePlan, content: Pick<Content, 'depth'>): string[] => {
  const variant = changedFact(plan, content);
  return variant === null ? [] : [`${CONTEXT_KEYS.changedTo}: ${(CONTEXT_SAYS[variant.dimension] as Record<string, string>)[variant.to]} "still_holds" is false.`];
};
/**
 * The same, on a look-alike that carries the earlier situation: the what-if put to the learner at the end of the session, which turns
 * the earlier circumstance back (a flip's `variantOf`), named by its reply key. Told after the earlier situation and what differs in it.
 */
const whatIfLine = (plan: GeneratePlan, content: Pick<Content, 'depth'>): string[] => {
  const variant = changedFact(plan, content);
  const said = 'said in one sentence as it would now be true of this situation';
  return variant === null ? [] : [`${LOOK_ALIKE_KEYS.whatIf}: "changed_fact" is ${said}: ${(CONTEXT_SAYS[variant.dimension] as Record<string, string>)[variant.to]} "still_holds" is false.`];
};

/**
 * The loans of a situation prompt (ruling R-E): with a context, the scenario slot also takes the empty point slot's room; a
 * refused reply is then shown in the conversation slot with the answer slot's. With none, nothing is lent to the scenario slot.
 */
function situationLoans(plan: GeneratePlan, cast = false): { prompt: Lend[]; shows: readonly Slot[] } {
  // A look-alike that carries the earlier text always takes the answer slot's room too (one rule): a refused reply on it is then told what
  // was wrong, and shown only where it fits the conversation slot's own room (`reaskText`).
  if (cast) return { prompt: [{ to: 'scenario', from: ['point', 'answer'] }], shows: [] };
  return plan.context === undefined ? { prompt: [], shows: ['point', 'answer'] } : { prompt: [{ to: 'scenario', from: ['point'] }], shows: ['answer'] };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Words that may stand before a colleague's role or name, and go with it when it becomes "the colleague". */
const DETERMINER = '(?:(?:the|our|their|your|its|a|an)\\s+)?';
/**
 * A text with an earlier scenario's colleague taken out: their role and their name, in any case, each
 * become "the colleague", taking a word such as "the" or "our" before them along ("the VP Sales" is
 * "the colleague", never "the the colleague").
 */
function withoutColleague(text: string, ask: { name: string; role: string }): string {
  let out = text;
  for (const said of [ask.role, ask.name]) {
    const words = said.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${DETERMINER}${words.map(escape).join('\\s+')}(?![\\p{L}\\p{N}])`, 'giu'), 'the colleague');
  }
  return out;
}

/** The earlier scenario the content holds under `id` and may be given to a writer: never a learner's own (look-alike.ts). */
function held(content: Content, id: string): Scenario | null {
  return earlierOf(content, id);
}

/**
 * The plan as it will be written: a contrast pair whose earlier scenario the content does not hold
 * has nothing to contrast with, so it is written as a case that breaks the usual, and its flip (the one fact that differs from
 * that scenario) goes with the contrast.
 */
export function planAsWritten(plan: GeneratePlan, content: Content): GeneratePlan {
  if (plan.kind !== 'contrast_pair') return plan;
  if (plan.contrastWith && held(content, plan.contrastWith)) return plan;
  const { flip: _dropped, ...rest } = plan;
  return { ...rest, kind: 'breaks_usual', contrastWith: null };
}

/**
 * The plan's lenses with the "how far" angle off a "do less" point (`lensesWithoutDepthOnLess`): the plan's own array where it already is. The
 * picker's plans are already so, and their record holds the angle each point is given; a plan made another way is put right here, in the
 * prompt of the point (`pointSlot`).
 */
export function lessAngleKept(plan: GeneratePlan): Lens[] {
  const fixed = lensesWithoutDepthOnLess(plan.lenses, plan.targets);
  const n = plan.targets.length;
  return fixed.every((l, i) => l === plan.lenses[i]) ? plan.lenses : [...fixed, ...plan.lenses.slice(n)];
}

const statementOf = (plan: GeneratePlan, content: Content, i: number) => {
  const t = plan.targets[i];
  const card = content.habit(t.habit);
  return { card, criterion: card.criteria.find((c) => c.id === t.criterion) };
};

/** The habits the situation must leave room for (name and what each point practices) and the deal topic, each block an equal share of the card slot. */
function situationCards(plan: GeneratePlan, content: Content): string {
  const habits = plan.targets.map((_, i) => statementOf(plan, content, i));
  const topics = plan.topics.map((id) => content.card(id)).flatMap((c) => (c.kind === 'topic' ? [c] : []));
  const habitHead = `The habits this scenario will practice, one point each; ${SITUATION_KEYS.habits}:`;
  const topicHead = 'The deal topic it leans on:';
  const heads = habitHead.length + 1 + (topics.length > 0 ? topicHead.length + 2 : 0);
  const blocks = habits.length + topics.length;
  const share = Math.floor((cap('card') - heads - blocks) / blocks);
  const habitBlock = ({ card, criterion }: (typeof habits)[number], i: number) => {
    const name = cut(card.name, 80);
    // A target that carries a "do less" statement is named, and no criterion's statement is given for it.
    if (plan.targets[i]?.depth !== undefined) return cut(`- ${name}`, share);
    const labels = ['- ', ': '];
    return cut(`${labels[0]}${name}${labels[1]}${cut(criterion?.statement ?? '', share - name.length - 4)}`, share);
  };
  const topicBlock = (t: (typeof topics)[number]) => {
    const name = cut(t.name, 80);
    const pit = t.pitfalls[0];
    const labels = ['Topic: ', '\nWhat it is: ', '\nA common pitfall: ', ' Remedy: '];
    const room = share - labels.join('').length - name.length;
    const what = cut(t.what_it_is, Math.floor(room / 2));
    const sign = cut(pit?.sign ?? '', Math.floor((room - what.length) / 2));
    const remedy = cut(pit?.remedy ?? '', room - what.length - sign.length);
    return cut(`${labels[0]}${name}${labels[1]}${what}${pit ? `${labels[2]}${sign}${labels[3]}${remedy}` : ''}`, share);
  };
  return [habitHead, ...habits.map(habitBlock), ...(topics.length > 0 ? ['', topicHead, ...topics.map(topicBlock)] : [])].join('\n');
}

type Parts = Parameters<typeof assemble>[0];

/**
 * Short, stable phrases of what a look-alike's situation prompt says when it carries the earlier text (a plan with a flip whose
 * earlier scenario records its cast: `castOf`), so a test can pin that its prompt carries each. `byFact` holds {word} (`withKey`).
 */
export const LOOK_ALIKE_KEYS = {
  head: 'Earlier situation, written in full:',
  same: 'This is the same matter as the earlier situation: the same company, the same other side and the same people',
  names: 'Every name is kept exactly as the earlier text writes it',
  differs: 'One circumstance is different now',
  changes: 'Every sentence of the earlier brief, message or facts that told or implied the earlier circumstance is changed to fit the new one, and nothing else is changed',
  inBrief: 'The new circumstance is told in the brief',
  // Where a fact tells the new circumstance ({word}): a sentence of the earlier brief, message or any other fact that told the earlier one
  // is left out, and nothing is changed to fit; the named fact alone tells the new one.
  leftOut: 'Every sentence of the earlier brief, message or facts other than the "{word}" fact that told or implied the earlier circumstance is left out, and nothing else of them is changed: they say nothing of the circumstance either way',
  byFact: 'The new circumstance is told by the "{word}" fact, and by it alone',
  // The reply's "variant" on a look-alike: a hypothetical for the end of the session, which turns the circumstance back. Told after the
  // earlier situation and what differs in it, so that it is not read as part of what differs.
  whatIf: 'The "variant" is the what-if put to the learner at the end of the session, and it turns the earlier circumstance back',
} as const;

/**
 * Short, stable phrases of the rules of a look-alike that keeps its cast, which say instead of the rules of any other plan (that the
 * company, the other side and the people are made up) that they are the earlier situation's. {company}, {other}, {name} and {role} hold
 * the names.
 */
export const CAST_RULE_KEYS = {
  frame: 'the learner is product counsel at {company}, the earlier situation\'s company',
  other: 'The other side is {other}, the earlier situation\'s other side',
  colleague: 'The colleague is {name}, {role}, the earlier situation\'s',
  invented: 'Any other person, company or product you need is one the earlier text names or, if it names none, one you make up, and you name no real one',
} as const;

/**
 * Which steps of giving way the earlier text took to fit its room, in order: the facts' questions went; the facts' texts were cut at
 * a sentence end (never below their first sentence); the brief was cut at a sentence end (never below its first); first sentences of
 * the facts were cut at a word.
 */
export interface GivingWay { questions: boolean; facts: boolean; brief: boolean; firstSentences: boolean }

/** The fewest characters a first sentence of a fact is cut to, when even the facts' first sentences do not fit. */
export const FIRST_SENTENCE_LEAST = 24;

/**
 * The whole-sentence prefixes of a text (the first is its first sentence), the sentences found by the app's own rule (`sentencesOf`, the
 * one the copy checks use: a stop after "Inc.", "U.S.", "No. 3" or "Dr." does not end one), not by the trimming rule of budget.ts.
 */
const prefixesOf = (text: string): string[] => {
  const t = text.trim();
  let at = 0;
  const out = sentencesOf(t).map((s) => {
    at = t.indexOf(s, at) + s.length;
    return t.slice(0, at);
  });
  return out.length > 0 || t === '' ? out : [t];
};

/**
 * `texts` cut to whole sentences to fit `space` characters together (each as the line `- word: text`, whose label is not counted here):
 * every text starts at its first sentence, never less; then the room that is left goes to the text that is shortest so far, a whole
 * sentence at a time, while any next sentence fits (the shortest first, so that room a short text does not use goes to the others).
 * Null where the first sentences alone do not fit.
 */
function shareOut(texts: readonly string[], space: number): string[] | null {
  const parts = texts.map(prefixesOf);
  const kept = parts.map(() => 1);
  const length = (i: number) => (parts[i][kept[i] - 1] ?? '').length;
  let left = space - texts.reduce((n, _, i) => n + length(i), 0);
  if (left < 0) return null;
  for (;;) {
    const next = parts
      .map((p, i) => ({ i, grows: kept[i] < p.length ? p[kept[i]].length - length(i) : Infinity }))
      .filter((c) => c.grows <= left)
      .sort((a, b) => length(a.i) - length(b.i) || a.i - b.i)[0];
    if (next === undefined) break;
    left -= next.grows;
    kept[next.i]++;
  }
  return parts.map((p, i) => p[kept[i] - 1] ?? '');
}

/**
 * The earlier situation as a writer is given it, to fit `room` characters. The told lines and the colleague's message are never cut.
 * In order of giving way: (1) the facts' questions go; (2) the six texts share the room left after the told lines, the brief and the
 * message, each keeping as many whole sentences as the room allows and never fewer than its first (`shareOut`); (3) where the first
 * sentences alone do not fit beside the brief, the brief is cut at a sentence end, never below its own first sentence; (4) only then
 * are the facts' first sentences cut at a word, with the usual mark, the longest first, to no fewer than FIRST_SENTENCE_LEAST
 * characters. Throws a BudgetError where even that does not fit.
 */
function earlierBlock(plan: GeneratePlan, cast: Cast, room: number): { text: string; gave: GivingWay } {
  const e = cast.earlier;
  const flip = plan.flip!;
  const says = (pole: string) => (CONTEXT_SAYS[flip.dimension] as Record<string, string>)[pole];
  const word = decidingFact(plan);
  const names = `${LOOK_ALIKE_KEYS.same}. ${LOOK_ALIKE_KEYS.names}: "company" is "${cast.company}", "counterparty" is "${cast.otherSide}", and the colleague is ${cast.colleague.name}, ${cast.colleague.role}.`;
  const changes = word === null
    ? [`${LOOK_ALIKE_KEYS.changes}. The earlier circumstance was: ${says(flip.from)}`, `${LOOK_ALIKE_KEYS.inBrief}.`]
    : [`${withKey(LOOK_ALIKE_KEYS.leftOut, word)}. The earlier circumstance was: ${says(flip.from)}`, `${withKey(LOOK_ALIKE_KEYS.byFact, word)}.`];
  const told = [names, `${LOOK_ALIKE_KEYS.differs}: ${says(flip.to)}`, ...changes];
  const message = `Earlier message from ${cast.colleague.name}, ${cast.colleague.role}: ${e.ask.text}`;
  const question = (f: Scenario['facts'][number]) => cut(e.suggestions.find((g) => g.fact === f.id)?.text ?? '', 200);
  const compose = (brief: string, briefCut: boolean, facts: string[]) =>
    [LOOK_ALIKE_KEYS.head, `Earlier brief${briefCut ? ' (its end is left out)' : ''}: ${brief}`, message, 'Earlier facts:', ...facts, ...told].join('\n');
  const lines = (texts: readonly string[]) => e.facts.map((f, i) => `- ${f.word}: ${texts[i]}`);
  const full = e.facts.map((f) => cut(f.text, 300));
  const withQuestions = e.facts.map((f) => `- ${f.word}: ${question(f)} ${cut(f.text, 300)}`.replace(/: {2}/, ': '));
  const gave: GivingWay = { questions: false, facts: false, brief: false, firstSentences: false };
  const whole = compose(e.brief, false, withQuestions);
  if (whole.length <= room) return { text: whole, gave };
  gave.questions = true;
  const noQuestions = compose(e.brief, false, lines(full));
  if (noQuestions.length <= room) return { text: noQuestions, gave };
  gave.facts = true;
  /** The room the six texts have beside this brief (and the label of the brief's cut, where it is). */
  const spaceBeside = (brief: string, briefCut: boolean) => room - compose(brief, briefCut, lines(full.map(() => ''))).length;
  const wholeBrief = shareOut(full, spaceBeside(e.brief, false));
  if (wholeBrief !== null) return { text: compose(e.brief, false, lines(wholeBrief)), gave };
  // The brief gives way a sentence at a time, longest first, to the longest that lets the six first sentences fit beside it.
  const briefs = prefixesOf(e.brief);
  for (let k = briefs.length - 2; k >= 0; k--) {
    const shared = shareOut(full, spaceBeside(briefs[k], true));
    if (shared !== null) return { text: compose(briefs[k], true, lines(shared)), gave: { ...gave, brief: true } };
  }
  // Even the brief's first sentence and the facts' first sentences do not fit: the facts' first sentences are cut at a word, longest first.
  const brief = briefs[0] ?? '';
  const briefCut = brief.length < e.brief.trim().length;
  const firsts = full.map((t) => prefixesOf(t)[0] ?? '');
  const space = spaceBeside(brief, briefCut);
  const capFor = (limit: number) => firsts.reduce((n, t) => n + Math.min(t.length, limit), 0);
  let limit = Math.max(...firsts.map((t) => t.length));
  while (limit > FIRST_SENTENCE_LEAST && capFor(limit) > space) limit--;
  if (capFor(limit) > space) {
    throw new BudgetError(`The earlier situation needs ${compose(brief, briefCut, lines(firsts.map((t) => trimModelText(t, FIRST_SENTENCE_LEAST)))).length} characters at the least; the room is ${room}.`);
  }
  const cuts = firsts.map((t) => (t.length > limit ? trimModelText(t, limit) : t));
  return { text: compose(brief, briefCut, lines(cuts)), gave: { ...gave, brief: briefCut, firstSentences: true } };
}

/** The situation prompt's parts, with how the earlier text gave way to fit (null where the plan carries none). */
function situationWritten(plan: GeneratePlan, content: Content, id: string): { parts: Parts; gave: GivingWay | null } {
  const p = planAsWritten(plan, content);
  const cast = castOf(p, content);
  const colleague = cast ? cast.colleague : colleagueFor(id);
  // The line is cut as other card text is (anchorLine); with none, the sentence is left out whole.
  const line = anchorLine(p, content, id);
  const when = statementWhen(p, content);
  const earlier = cast ? null : p.contrastWith ? held(content, p.contrastWith) : null;
  const head = 'Earlier scenario, which this one should resemble at first:\n';
  // With a flip, the one fact that differs from it, where the level shows it (situationPath): in the brief, or only by asking.
  const differs = earlier && p.flip ? [differsLine(p.flip, situationPath(p) === 'fact')] : [];
  // The earlier ask without its colleague: the brief is about the colleague the code chose for this one.
  const contrast = earlier
    ? [`${head}${cut(`${cut(withoutColleague(withoutSecondLook(earlier.title), earlier.ask), 120)}\nIts ask: ${withoutColleague(earlier.ask.text, earlier.ask)}`, CONTRAST_MAX - head.length)}`, ...differs]
    : [];
  const before = [
    `Support level: ${p.level}`,
    `Kind of case: ${KINDS[p.kind]}`,
    `Industry: ${p.industry}`,
    `Deal type: ${p.dealType}`,
    `${SITUATION_KEYS.colleague}${cut(colleague.name, 60)}, ${cut(colleague.role, 80)}, a business colleague at that company. ${SITUATION_KEYS.roleFits}.${line === null ? '' : anchorSentence(line, when === null || situationPath(p) === 'brief')}`,
    ...contextLines(p, when, line !== null, content, cast !== null),
  ];
  // Where the plan keeps its cast: the rules that say the cast is the earlier situation's, and after the earlier situation (and the lines
  // that tell what differs in it) the what-if of the reply's variant.
  const rules = cast ? situationRules(cast) : SITUATION_RULES;
  const after = cast ? [...whatIfLine(p, content), rules] : [rules];
  // The earlier situation, given whole where it fits, in the room the rest leaves: a line after the rest, one newline before what follows it.
  const given = cast ? earlierBlock(p, cast, roomOf('scenario', ['point', 'answer']) - [...before, ...after].join('\n').length - 1) : null;
  return {
    parts: {
      // The deciding fact's line, where one is named, and the call at the plan's "do less" point, where it has one, close the role.
      role: situationRole(p, content),
      card: situationCards(p, content),
      scenario: [...before, ...contrast, ...(given ? [given.text] : []), ...after].join('\n'),
    },
    gave: given?.gave ?? null,
  };
}

/**
 * The situation's role: the reply's shape, the deciding fact's line where a fact is named, and the call at the plan's "do less" point, which
 * names the habit it is about (the card's name, cut as the prompts cut it). Where the role would not fit its room with the name, the call
 * is told without it, as it was.
 */
function situationRole(p: GeneratePlan, content: Content): string {
  const told = statementCall(p, content);
  const word = decidingFact(p);
  const headWith = (aims: 0 | 1 | 2) => (word === null ? situationShape(aims) : decidingRole(word, aims));
  const at = lessTarget(p);
  const call = told === null || at === null ? null : callLine(told, cut(content.habit(at.habit).name, 80));
  const join = (head: string, tail: string | null) => [head, tail].filter((x) => x !== null).join('\n');
  // The name is kept wherever the role fits with it and no aim, as it was; the aims come after it, as many as the room then leaves.
  const tail = call !== null && join(headWith(0), call).length <= cap('role') ? call : callLine(told);
  for (const aims of [2, 1] as const) {
    const role = join(headWith(aims), tail);
    if (role.length <= cap('role')) return role;
  }
  return join(headWith(0), tail);
}

function situationParts(plan: GeneratePlan, content: Content, id: string): Parts {
  return situationWritten(plan, content, id).parts;
}

/** How the earlier text gave way to fit the situation prompt of this plan (`GivingWay`); null where the plan carries no earlier text. */
export function situationGave(plan: GeneratePlan, content: Content, id: string): GivingWay | null {
  return situationWritten(plan, content, id).gave;
}

/**
 * The prompt for a plan's situation, for the scenario id: the id picks the colleague and the anchor's
 * trigger line. It reads cards only through the content, and nothing from the learner's history.
 * Throws when the plan names a card the content lacks.
 */
export function situationPrompt(plan: GeneratePlan, content: Content, id: string): { system: string; user: string } {
  return assemble(situationParts(plan, content, id), { lend: situationLoans(plan, castOf(planAsWritten(plan, content), content) !== null).prompt });
}

/**
 * Short, stable phrases of what a "do less" point's prompt says (a target with `depth`), so a test can pin that its prompt
 * carries each. None is in the prompt of a point done in full.
 */
export const LESS_KEYS = {
  blockHead: 'What follows is decided for this point; it is not a list of things to avoid.',
  decided: 'At this point an experienced counsel does less than the whole habit. That is decided; do not argue it or soften it.',
  /** `decided` in place, on a statement that keeps nothing of the habit (not `keepsSomething`): the call is not to do it at all. */
  decidedNot: 'At this point an experienced counsel does not do this habit at all. That is decided; do not argue it or soften it. "key", "second" and the reveal propose nothing this habit would add: they say what counsel does as the deal stands.',
  when: 'When: ',
  call: 'The call: ',
  givesUp: 'What it gives up: ',
  noteForLater: 'What to note for later: ',
  accepted: 'What is accepted by not doing it: ',
  bringsBack: 'What would bring it back: ',
  /**
   * Task 65 (ruling R-BR, item 4, the design session's words, verbatim): told to the writer of a "do less" point whose kind is `defer`, and
   * to no other, on the first ask and every re-ask. It sits in that kind's own lines of the card's block, after `bringsBack` (`lessBlock`),
   * where the point's other kind-specific lines are: the role has no room for it.
   */
  deferNames: 'Name the specific matter being put off, so it can be picked up later.',
  /** The line rule 1 ends with on a "do less" point, after a point in full's rule 1 whole (Task 59, ruled by the design session; it replaced Task 53's). */
  question: 'The question never states, assumes or prices the answer: doing the whole habit or doing less must both fit it.',
  key: '"key" is the call, as a sentence about this situation: what counsel does here with this habit left undone.',
  /** Rule 6's first sentence in place of `key`, on a statement that still keeps something (`keepsSomething`); said nowhere else. */
  keeps: '"key" names what is still done here, in this situation\'s own terms.',
  keyOwn: 'Do not repeat the words of "When" or "The call" above: say the call in this situation\'s terms.',
  /** `keyOwn` on a statement that keeps nothing: the call's words are not forbidden (and nowhere is it said they may be used). */
  keyOwnShort: 'Do not repeat the words of "When" above: say the call in this situation\'s terms.',
  second: '"second" is the reason: what in this situation makes that the call.',
  /** Rule 7 in place of `second`, where the app named the fact that tells the circumstance the call rests on (`decidingFact`); holds {word} (`withKey`). */
  secondFact: '"second" is the reason: how what the {word} fact tells makes that the call.',
  required: 'It is required.',
  reveal: '"reveal" is the reason in this context, in one or two sentences, at most 300 characters; the app adds the rest.',
} as const;

/** What "third" is on a "do less" point, by its kind (D15). */
export const THIRD_BY_KIND: Record<PointKind, string> = {
  lightly: 'what is given up, or what to watch for later',
  concede: 'what is given up, or what to watch for later',
  go_ahead: 'what is accepted by not doing it',
  defer: 'what would bring it back',
  hold: 'what would change that decision',
  escalate: 'who owns the risk and what they need to decide',
};

const POINT_INTRO = "You write one point of a training scenario for a lawyer learning to advise on technology deals: the mentor's question at this point, what a good answer notices, and the reasoning. The situation is under SCENARIO and the habit this point practices is given below. An app checks what you write before anyone reads it.";
/**
 * `revealMax` is told as an aim in words and the limit in characters side by side where the role has room for them (the full point, 900; the
 * aim is the limit's target, `targetOf`, in words); a "do less" point's 300 is not (its role is within 11 characters of its room).
 */
const POINT_SHAPE = (revealMax: number, aimed = false) => [
  'Reply with JSON only, in exactly this shape:',
  '{ "question": "<the mentor\'s question, at most 300 characters>",',
  '  "key": N, "second": N, "third": N,',
  `  "reveal": "<${aimed ? `aim for about ${wordsOf(targetOf(revealMax))} words; never more than ${revealMax} characters` : `at most ${revealMax} characters`}>" }`,
];
const NOTICE_SHAPE = 'N is { "label": "<at most 80 characters>", "text": "<at most 300 characters>" }.';
const RULE_1_OPENING = `The question ${POINT_KEYS.habitThinking}. It is ${POINT_KEYS.oneQuestion}.`;
const RULE_1 = `${RULE_1_OPENING} ${POINT_KEYS.leadIn}.`;
const RULES_2_TO_5 = [
  `2. ${POINT_KEYS.lens}, and it never shapes a notice. ${POINT_KEYS.lensFit}.`,
  `3. ${POINT_KEYS.onlySituation}. ${POINT_KEYS.nothingNew}.`,
  `4. ${POINT_KEYS.notAnswered}: never ask about something they wrote, or whether they did something.`,
  `5. The question may use what the ask and the brief say. ${POINT_KEYS.noFact}; the learner has to ask for those.`,
];
const LABEL_RULE = `Each "label" says what the learner did: ${POINT_KEYS.label}. ${POINT_KEYS.labels}.`;
const LAST_RULE = `${POINT_KEYS.noWrong}. ${POINT_KEYS.invented}.`;

const POINT_ROLE = [
  POINT_INTRO,
  ...POINT_SHAPE(900, true),
  `${NOTICE_SHAPE} "third" may be left out.`,
  'Rules:',
  `1. ${RULE_1}`,
  ...RULES_2_TO_5,
  `6. "key" ${POINT_KEYS.key}: its "text" says it as a sentence about this situation, true of every answer that shows the habit, with no remedy and no number, and not copied from a fact.`,
  `7. "second" and "third" are ${POINT_KEYS.further}: each a different idea, each a sentence about this situation, never about the learner. A remedy or a number belongs here or in the reveal.`,
  `8. ${LABEL_RULE}`,
  `9. "reveal" says, in the mentor's voice, ${POINT_KEYS.reveal}, from the facts.`,
  `10. ${LAST_RULE}`,
].join('\n');

/**
 * The role of a "do less" point's prompt, by its kind (rulings 1 and 2 of Task 5): the same as a point's, but "third" is
 * required and the reveal is at most 300 characters in the shape; rule 1 is a point in full's rule 1 whole, and ends with the ruled line that
 * the question never states, assumes or prices the answer (`LESS_KEYS.question`); rules 6 to 8 say the call, the reason and the kind's third; the label rule stays word for word as rule 9; the reveal
 * is rule 10; today's rule 10 is rule 11.
 *
 * STANDING RULE (the design session, Task 59): any instruction given only to the "do less" point's writer is a candidate tell, a way for a reader to
 * pick that point out from the others, and is checked by measurement (the blind reader columns) before it is kept. What this prompt says that a
 * point in full's does not is listed in the Task 59 report; nothing is added to it without that measurement.
 */
function lessRole(kind: PointKind, keeps = false, fact?: QuestionWord): string {
  const role = (own: string) => lessRoleWith(kind, keeps, fact, own);
  // A call not to do the habit at all: rule 6 does not forbid the call's words, in one form at every level and for every such kind.
  return role(keeps ? LESS_KEYS.keyOwn : LESS_KEYS.keyOwnShort);
}

function lessRoleWith(kind: PointKind, keeps: boolean, fact: QuestionWord | undefined, own: string): string {
  return [
    POINT_INTRO,
    ...POINT_SHAPE(LESS_REVEAL_MAX),
    NOTICE_SHAPE,
    'Rules:',
    // Rule 1 as a point in full has it, lead-in clause included, then the one ruled line, in the place Task 53's line had (Task 59).
    `1. ${RULE_1} ${LESS_KEYS.question}`,
    ...RULES_2_TO_5,
    `6. ${keeps ? LESS_KEYS.keeps : LESS_KEYS.key} ${own}`,
    `7. ${fact === undefined ? LESS_KEYS.second : withKey(LESS_KEYS.secondFact, fact)}`,
    `8. "third" is ${THIRD_BY_KIND[kind]}, in this situation. ${LESS_KEYS.required}`,
    `9. ${LABEL_RULE}`,
    `10. ${LESS_KEYS.reveal}`,
    `11. ${LAST_RULE}`,
  ].join('\n');
}

/**
 * The habit card for one point: name, one line, what it practices, its own stems, and what the mentor
 * says on a miss. A stem the device would refuse as a question is not shown; with none left, the
 * stems block is left out. A "do less" point is shown its own card's stems exactly as a point in full is, unfiltered (Task 59).
 */
function pointCard(plan: GeneratePlan, content: Content, index: number): string {
  const { card, criterion } = statementOf(plan, content, index);
  const misses = criterion ? [criterion.nudge, ...criterion.smaller_steps] : [];
  const less = plan.targets[index]?.depth !== undefined;
  const stems = shownStems(card);
  // Fixed caps that together stay within the card slot whatever the card holds. A "do less" point is not told the criterion's
  // statement: the criterion is chosen without regard to the statement, and a writer told both followed the criterion.
  return [
    `Habit: ${cut(card.name, 80)}`,
    `In one line: ${cut(card.one_line, 300)}`,
    ...(less ? [] : [`This point practices: ${cut(criterion?.statement ?? '', 500)}`]),
    ...(stems.length > 0 ? [`${POINT_KEYS.stems}:`, ...stems.map((s) => `- ${cut(s, 180)}`)] : []),
    // The mentor's later lines are the criterion's own (its nudge and smaller steps): not told to a "do less" point's writer.
    ...(less ? [] : [`What the mentor will say later if the learner misses it; ${POINT_KEYS.misses}:`, ...misses.map((m) => `- ${cut(m, 300)}`)]),
  ].join('\n');
}

/** The situation as written: title, ask line, brief and all six facts. Only the brief is trimmed, and only if the slot forces it. */
function situationText(s: Situation): string {
  const head = `${cut(s.title, 120)}\n${cut(`${s.ask.name} (${s.ask.role}) asks: ${s.ask.text}`, 600)}`;
  const facts = ['Facts:', ...WORDS.map((w) => `- ${w}: ${cut(s.facts[w].text, 300)}`)].join('\n');
  const room = cap('scenario') - head.length - facts.length - 2;
  return `${head}\n${cut(s.brief, room)}\n${facts}`;
}

/**
 * What a look-alike's first point, pressed in full, is told its notices are for: `said` is the sentence of the turned fact, which
 * ends with its own full stop.
 */
export const contrastNotices = (said: string, earlier: EarlierCall | null = null) =>
  earlier === null
    ? `This question asks what is different from the earlier situation. The key notice is the one fact that differs here: ${said} The second notice is what that changes about how to go at this habit here. The third is one thing that stays the same.`
    : `This question asks what is different from the earlier situation. Earlier the call was: ${earlier.call}. Here the habit is done in full. The key notice is the one fact that differs here, in this deal's terms: ${said} The second notice is what that changes: what was ${earlier.verb} before is now done in full, said in this deal's terms. The third is one thing that stays the same.`;

/** What the earlier "do less" point's kind says was done with the habit, as the second notice's sentence names it ("what was {verb} before"). */
export const EARLIER_VERB: Record<PointKind, string> = {
  lightly: 'done lightly',
  concede: 'conceded',
  go_ahead: 'skipped',
  defer: 'left for later',
  hold: 'left closed',
  escalate: "passed to the risk's owner",
};

/** The most characters of the earlier statement's call that the first point's prompt gives (cut as a statement's text is). */
export const EARLIER_CALL_MAX = 160;

/** The earlier statement's call, as the earlier scenario stored it, and the verb of its kind. */
export interface EarlierCall { call: string; verb: string }

/**
 * Where the plan has a flip, the look-alike's anchor point is done in full (no depth) and the earlier scenario's point on the anchor habit
 * was a "do less" point (its stored point carries `depth`): that point's own words for the call (what is still done for "lightly", what is
 * done instead for every other kind), cut by `fit` and with a last full stop dropped, and its kind's verb. Null in every other case,
 * including a scenario stored before depth was recorded on a point.
 */
export function earlierCallOf(plan: GeneratePlan, content: Content): EarlierCall | null {
  const at = contrastPoint(plan);
  if (plan.flip === undefined || at < 0 || plan.targets[at].depth !== undefined) return null;
  const earlier = earlierOf(content, plan.contrastWith);
  const depth = earlier?.points.find((p) => p.habit === plan.anchor)?.depth;
  if (depth === undefined) return null;
  const words = depth.level === 'lightly' ? depth.does : depth.insteadSays;
  if (typeof words !== 'string' || words.trim() === '') return null;
  // Over the limit: cut at a word, with no ellipsis (the prompt's `fit` adds one, and the sentence then adds its own full stop: "….").
  // This is a cut of its own, in place of `cut`.
  return { call: atWord(words, EARLIER_CALL_MAX).replace(/\.$/, ''), verb: EARLIER_VERB[depth.level] };
}

/** A call's words as they are when within `max`; over it, cut at the last word that fits, with no ellipsis and no trailing stop or comma. */
function atWord(words: string, max: number): string {
  const whole = words.trim();
  if (whole.length <= max) return whole;
  const head = whole.slice(0, max + 1);
  const space = head.lastIndexOf(' ');
  return (space > 0 ? head.slice(0, space) : whole.slice(0, max)).replace(/[\s.,;:]+$/, '');
}

/**
 * What a look-alike's first point, where less is the call, is told its second notice is for (after its role's line for "second"):
 * the one fact that differs, `said` being the sentence of the turned fact, which ends with its own full stop.
 */
export const contrastSecond = (said: string) =>
  `This question asks what is different from the earlier situation. "second" names the one fact that differs here: ${said}`;

/**
 * Task 63 (ruling R-BL, the design session's words, verbatim): what a "do less" point's writer is told of the points shown before it, with
 * `{earlier reveals}` every earlier point's reveal, whole, in the order shown, each in double quotes, joined by "; " (`lessEarlierLine`).
 * Not given where the "do less" point is shown first (there is no earlier point), and never to any other point.
 */
export const LESS_EARLIER_LINE = 'Earlier in this session the learner did the usual work on this deal: {earlier reveals}. Where that bears on this point, say why on this deal less is right, without calling the earlier work wrong.';

/**
 * The loan a "do less" point's prompt takes where it is given `LESS_EARLIER_LINE` (Task 63 review, F1, ruled): its point part may also use
 * the room of the answer slot, which a writing prompt leaves empty (a writing prompt carries no learner answer). Only that prompt's point
 * part borrows it (its scenario part borrows nothing), so the answer slot's room is used once at most, and the whole prompt stays within
 * the sum of its slots. The questions already asked are given as at any point (`pointSlotWith`); the line takes what is left.
 */
export const LESS_POINT_LOAN: Lend = { to: 'point', from: ['answer'] };

/**
 * What a "do less" point's writer was shown of the earlier reveals: the line as given (null: none), and which of the reveals offered it
 * holds (`shown`) and which were left out for room (`leftOut`), each by its place in the list offered, earliest first.
 */
export interface EarlierReveals {
  line: string | null; shown: number[]; leftOut: number[];
  /** Whether the anchor's reveal is among those shown (ruling R-BM); null where no reveal offered is the anchor's. */
  anchorShown: boolean | null;
}

/** `LESS_EARLIER_LINE` with these reveals, whole, each in double quotes, joined by "; ", in the order given. */
export function lessEarlierLine(reveals: readonly string[]): string {
  return LESS_EARLIER_LINE.replace('{earlier reveals}', () => reveals.map((r) => `"${r}"`).join('; '));
}

/**
 * The line for `reveals` (in the order shown) within `room` characters: every reveal where they all fit. Otherwise which to KEEP is chosen
 * in this priority (ruling R-BM): (1) the anchor's point's reveal (`anchor`, its place in `reveals`; null where none offered is the
 * anchor's: the anchor's point is shown after the "do less" point, or is that point, or was given up), (2) the latest, (3) the others from
 * the latest backwards. Each in turn is kept where it fits beside those already kept, and passed over where it does not (a later one in the
 * priority may still fit). Never is a reveal cut. The kept reveals stand in the line in the order shown; the priority decides only which
 * are kept. With no reveal there is no line. Where not one reveal fits (not even the latest alone), throws the budget's error: the plan's preflight builds this line with a reveal at its longest before any request is made, so a
 * plan for which it could throw is refused before anything is paid. (With the answer slot lent, `LESS_POINT_LOAN`, no plan whose point
 * part fits without the line reaches this: the line then has at least the answer slot's whole room, which holds the longest reveal.)
 */
export function earlierRevealsFit(reveals: readonly string[], room: number, anchor: number | null = null): EarlierReveals {
  const anchorAt = anchor !== null && anchor >= 0 && anchor < reveals.length ? anchor : null;
  if (reveals.length === 0) return { line: null, shown: [], leftOut: [], anchorShown: null };
  const latestFirst = reveals.map((_, i) => reveals.length - 1 - i);
  const priority = anchorAt === null ? latestFirst : [anchorAt, ...latestFirst.filter((i) => i !== anchorAt)];
  const kept = new Set<number>();
  const lineOf = (keep: ReadonlySet<number>) => lessEarlierLine(reveals.filter((_, i) => keep.has(i)));
  for (const i of priority) {
    const next = new Set([...kept, i]);
    if (lineOf(next).length <= room) kept.add(i);
  }
  if (kept.size > 0) {
    const all = reveals.map((_, i) => i);
    return { line: lineOf(kept), shown: all.filter((i) => kept.has(i)), leftOut: all.filter((i) => !kept.has(i)), anchorShown: anchorAt === null ? null : kept.has(anchorAt) };
  }
  const latest = lessEarlierLine(reveals.slice(-1)).length;
  throw new BudgetError(`The line of the earlier reveals is ${latest} characters with the latest reveal alone; the room for it is ${room}.`);
}

/**
 * The point slot: the angle, then the questions already written, each an equal share of what is left of the slot after the angle. Where
 * the point is a "do less" point and `reveals` (the reveals of the points shown before it, in the order shown) is not empty, also
 * `LESS_EARLIER_LINE`, after the angle: the questions are given exactly as at any point (the same share, as if the line were not there),
 * and the line takes what is left of the point slot with the answer slot lent (`LESS_POINT_LOAN`), whole reveals left out from the
 * earliest. `lend`: the loan the prompt then takes (none where no line is given).
 */
function pointSlotWith(plan: GeneratePlan, content: Content, index: number, earlier: string[], others: string | null, reveals: readonly string[], anchorReveal: number | null = null): { text: string; reveals: EarlierReveals | null; lend: Lend[] } {
  const lens = plan.lenses[index];
  if (lens === undefined) throw new Error(`The plan has no lens for target ${index + 1}.`);
  // A look-alike's first point: its question is the device's, given here; the angle stays for the notices and the reveal. Pressed in
  // full, what its notices are for: the one fact that differs, what that changes, and one thing that stays (`turnedSaid`).
  // Where less is the call there (`turnedSaidWhereLess`), the key notice is the call and the second is that fact.
  const said = turnedSaid(plan);
  const saidLess = turnedSaidWhereLess(plan);
  const written = index === contrastPoint(plan)
    ? `\n${POINT_KEYS.written}: "${CONTRAST_QUESTION}" Write the notices and the reveal for that question.${said === null ? '' : `\n${contrastNotices(said, earlierCallOf(plan, content))}`}${saidLess === null ? '' : `\n${contrastSecond(saidLess)}`}`
    : '';
  // What a point in full is told of the plan's "do less" point (`otherPointLine`) follows the angle, before the questions already asked.
  // The angle "how far this needs to be taken" is never the angle of a "do less" point (Task 53): it asks about extent, which is what that
  // question must not do. The picker's plans never give it (`lensesWithoutDepthOnLess`); a plan made another way is put right here, the same way: that point takes the lens its next point drew (a plan holds no spare), and no other point's angle moves.
  const shown = lessAngleKept(plan)[index];
  const angle = `${POINT_KEYS.angle}${LENS_LINE[shown]}.${written}${others === null ? '' : `\n${others}`}`;
  const head = `Questions already asked at earlier points; ${POINT_KEYS.earlier}:`;
  // The questions, as at any point: each an equal share of the point slot after the angle.
  const each = earlier.length === 0 ? 0 : Math.floor((cap('point') - angle.length - head.length - 2) / earlier.length) - 3;
  const questions = earlier.length === 0 ? null : [head, ...earlier.map((q) => `- ${cut(q, each)}`)].join('\n');
  if (plan.targets[index]?.depth === undefined || reveals.length === 0) return { text: questions === null ? angle : `${angle}\n${questions}`, reveals: null, lend: [] };
  // The line: what is left of the point slot with the answer slot lent, after the angle, its newline, and the questions with theirs.
  const room = roomOf('point', LESS_POINT_LOAN.from) - angle.length - 1 - (questions === null ? 0 : questions.length + 1);
  const less = earlierRevealsFit(reveals, room, anchorReveal);
  return { text: [angle, less.line, questions].filter((x): x is string => x !== null).join('\n'), reveals: less, lend: [LESS_POINT_LOAN] };
}

/**
 * The block a "do less" point's card gains (after the card as it is: its name, line and stems, with no criterion and no misses): that less is decided, the statement's
 * words, the call (what is still done for "lightly"; what is done instead for every other kind), and the data's field the kind's
 * third names. Each cut to the stored point's own cap. A defer point is also told to name what it puts off (`LESS_KEYS.deferNames`, Task 65).
 */
function lessBlock(depth: NonNullable<Target['depth']>, content: Content): string {
  const prose = statementProse(content, depth.statement);
  const d = depthBlockOf(depth, prose);
  // Where the statement keeps something of the habit it is said as it was; otherwise the call is not to do the habit at all.
  const lines = [keepsSomething(d) ? LESS_KEYS.decided : LESS_KEYS.decidedNot, `${LESS_KEYS.when}${cut(d.when, STATEMENT_MAX)}`];
  if (d.level === 'lightly') return [...lines, `${LESS_KEYS.call}${cut(d.does, STATEMENT_MAX)}`].join('\n');
  lines.push(`${LESS_KEYS.call}${cut(d.insteadSays, INSTEAD_SAYS_MAX)}`);
  if (d.level === 'concede') lines.push(`${LESS_KEYS.givesUp}${cut(d.givesUp, STATEMENT_MAX)}`, `${LESS_KEYS.noteForLater}${cut(d.noteForLater, STATEMENT_MAX)}`);
  if (d.level === 'go_ahead') lines.push(`${LESS_KEYS.accepted}${cut(d.givesUp, STATEMENT_MAX)}`);
  if (d.level === 'defer') lines.push(`${LESS_KEYS.bringsBack}${cut(d.noteForLater, STATEMENT_MAX)}`, LESS_KEYS.deferNames);
  return lines.join('\n');
}
/**
 * What a point other than a "do less" point is told of that point (Task 54), so it neither gives the call away nor contradicts it, in
 * the point's own slot after the angle (the role has no room left, and the card has none at its longest). One line for each "do less"
 * target of the plan, by where this point stands in the plan's order relative to it, in the plan's order of those targets:
 * - a point shown before it is told NOTHING of it (Task 60 ruled: the boundary line of Task 54 and the line that gave it the call, tried in
 *   Task 60's first commit, are both gone; measured, neither did its work). Such a point's prompt is a point in full's of a plan with no "do less" point;
 * - a point shown after it is told the call, in the words the app holds for that target (`statementCall`), as settled and worked through,
 *   not to be reopened, rebuilt or argued past, and to be built on where the point touches it.
 * `{habit}` is the habit's name as the point's own card shows it (cut to 80); `{call}` the call's words, cut as the situation's writer's
 * are. The line about the named fact (Task 51) is gone from every prompt. Null where no line is told: for
 * the one "do less" point itself (its own prompt is not told of itself), for a plan with no "do less" target, and for a plan with no context.
 */
export const OTHER_POINT_KEYS = {
  after: 'An earlier point of this session settled "{habit}" with this call, and the learner has worked through it: {call}. Do not reopen it, rebuild what it left out or argue for more; where your point touches it, build on it.',
} as const;

/**
 * The call's words a "do less" target is told by (`otherPointLine`): `statementCall`'s (no context, no words: no call), but cut at a word, as the
 * first point's earlier call is, never inside one, and with a last full stop dropped. Null where the statement's words hold no call (the point's own
 * step refuses such a plan: `depthBlockOf`).
 */
function calledAs(plan: GeneratePlan, content: Content, t: Target): string | null {
  if (t.depth === undefined || statementCall(plan, content, t) === null) return null;
  const prose = statementProse(content, t.depth.statement);
  return atWord(t.depth.level === 'lightly' ? prose.does! : prose.insteadSays!, CALL_MAX).replace(/\.$/, '');
}

function otherPointLine(plan: GeneratePlan, content: Content, index: number): string | null {
  if (plan.context === undefined) return null;
  const lines = plan.targets.flatMap((t, at) => {
    // Only a "do less" point shown BEFORE this point is told (its call, as settled); one shown after it, and the point itself, are not.
    if (t.depth === undefined || at >= index) return [];
    const habit = cut(content.habit(t.habit).name, 80);
    // A statement whose words hold no call is not told (the point's own step refuses such a plan: `depthBlockOf`).
    const call = calledAs(plan, content, t);
    if (call === null) return [];
    return [OTHER_POINT_KEYS.after.replace('{habit}', () => habit).replace('{call}', () => call)];
  });
  return lines.length === 0 ? null : lines.join('\n');
}

/**
 * The habit's name and the call's words of each "do less" point that the point at `index` is shown before. The point is told nothing of it
 * (`otherPointLine`); these are what the phrase check on its shown texts (`beforeShownFindings`) compares them with.
 */
function toldBefore(plan: GeneratePlan, content: Content, index: number): { habit: string; call: string; when: string }[] {
  if (plan.context === undefined) return [];
  return plan.targets.flatMap((t, at) => {
    if (at <= index || calledAs(plan, content, t) === null) return [];
    // The call's words whole (not cut as a line would cut them) and the statement's circumstance.
    const prose = statementProse(content, t.depth!.statement);
    return [{ habit: cut(content.habit(t.habit).name, 80), call: (t.depth!.level === 'lightly' ? prose.does! : prose.insteadSays!).trim(), when: prose.when }];
  });
}

/**
 * What a point's prompt is built from: `reveals`, the reveals of the points kept before it, in the order shown (read on a "do less" point
 * only), and `revealsAt`, the plan's index of each (default: 0, 1, 2, …, as where every earlier point was kept): it says which, if any, is
 * the anchor's point's reveal, kept first where not all fit (ruling R-BM).
 */
interface PointArgs { plan: GeneratePlan; content: Content; situation: Situation; index: number; earlier: string[]; reveals?: readonly string[]; revealsAt?: readonly number[] }

/**
 * The place, in the reveals offered, of the anchor's point's reveal (ruling R-BM). The anchor's point is found by its PLAN INDEX, as
 * `contrastPoint` finds it (the plan's first target on the anchor habit; Task 63 review, R2-a), never by habit among the reveals: another
 * point on the same habit neither stands in for it nor hides it. Null where the "do less" point is the anchor's point itself, or the
 * anchor's point's reveal is not offered (it is shown after the "do less" point, or was given up).
 */
function anchorRevealOf(a: PointArgs): number | null {
  const reveals = a.reveals ?? [];
  const anchorAt = a.plan.targets.findIndex((t) => t.habit === a.plan.anchor);
  if (anchorAt < 0 || anchorAt === a.index) return null;
  const at = reveals.findIndex((_, k) => (a.revealsAt?.[k] ?? k) === anchorAt);
  return at < 0 ? null : at;
}

function pointBuilt(a: PointArgs): { parts: Parts; reveals: EarlierReveals | null; lend: Lend[] } {
  const depth = a.plan.targets[a.index]?.depth;
  const card = pointCard(a.plan, a.content, a.index);
  // Whether the statement still keeps something is read off the stored point's depth (its move, and the file's mark).
  const keeps = depth !== undefined && keepsSomething(depthBlockOf(depth, statementProse(a.content, depth.statement)));
  const slot = pointSlotWith(a.plan, a.content, a.index, a.earlier, otherPointLine(a.plan, a.content, a.index), a.reveals ?? [], anchorRevealOf(a));
  return {
    parts: {
      role: depth === undefined ? POINT_ROLE : lessRole(depth.level, keeps, a.situation.deciding),
      card: depth === undefined ? card : `${card}\n\n${LESS_KEYS.blockHead}\n${lessBlock(depth, a.content)}`,
      scenario: situationText(a.situation),
      point: slot.text,
    },
    reveals: slot.reveals,
    lend: slot.lend,
  };
}

/**
 * The prompt for point `index` of the plan, written against the situation as written. `earlier`:
 * the questions of the points already kept. `reveals`: their reveals, in the same order, which a "do less" point is shown
 * (`LESS_EARLIER_LINE`); any other point is not. Throws when the plan names a card the content lacks,
 * or has no lens for this target, or (the budget's error) when even the latest reveal does not fit its room. A "do less" point given
 * the line is assembled with the answer slot lent to its point part (`LESS_POINT_LOAN`).
 */
export function pointPrompt(a: PointArgs): { system: string; user: string } {
  const built = pointBuilt(a);
  return assemble(built.parts, { lend: built.lend });
}

/** Which of the reveals offered a "do less" point's prompt holds and which it left out for room (`earlierRevealsFit`); null where it is given no line. */
export function pointRevealsShown(a: PointArgs): EarlierReveals | null {
  return pointBuilt(a).reveals;
}

/**
 * How a refused reply is asked for again when it cannot be shown (it does not fit the room, see `reaskText`): what was
 * wrong with it alone, in the otherwise unused conversation slot.
 */
export const FEEDBACK_HEAD = 'Your last reply was not accepted. Write it again and fix exactly this:';
export const FEEDBACK_MAX = 5;
export const FEEDBACK_LINE_MAX = 200;

/**
 * The feedback block for a refused reply: at most five problems the model can act on, each led by
 * its field in plain words and cut to 200 characters, quoting nothing the reply said but the words by which a question gives a fact away (see `Finding`). Null when
 * there is none to send (only a prompt that does not fit, or a field the code sets): the reply is
 * then asked for again as it was first asked.
 */
export function feedback(findings: Finding[]): string | null {
  const lines = feedbackLines(findings);
  return lines.length === 0 ? null : [FEEDBACK_HEAD, ...lines].join('\n');
}

/** The feedback's lines, at most five, each once. */
function feedbackLines(findings: Finding[]): string[] {
  // Each line once, before the cut to five: a line said twice would take a slot from a different problem.
  // A finding marked `whole` (the clash line, Task 69) is not cut: it reaches the writer as written. Every other line keeps the cap.
  const line = (f: Finding) => `${fieldName(f.field ?? f.path)}: ${f.says}`;
  const lines = [...new Set(findings.flatMap((f) => (f.says === null ? [] : [`- ${f.whole ? line(f) : cut(line(f), FEEDBACK_LINE_MAX)}`])))];
  return lines.slice(0, FEEDBACK_MAX);
}

/**
 * A path of a reply the provider refused, as `fieldName` reads a path of a written scenario: a situation's facts are keyed by their
 * question word and a point's notices are "key", "second" and "third". The point's own place does not matter to `fieldName`.
 */
function replyPath(of: 'situation' | 'point' | 'fit', path: string): string {
  if (of === 'situation') {
    const fact = /^facts\.(\w+)\.(\w+)$/.exec(path);
    const at = fact ? WORDS.indexOf(fact[1] as QuestionWord) : -1;
    return fact && at >= 0 ? `facts.${at}.${fact[2]}` : path;
  }
  if (of === 'point') {
    const notice = /^(key|second|third)\.(label|text)$/.exec(path);
    if (notice) return `points.0.notices.${['key', 'second', 'third'].indexOf(notice[1])}.${notice[2]}`;
    return /^(question|reveal)$/.test(path) ? `points.0.${path}` : path;
  }
  return path;
}

/**
 * The margin a re-ask for length adds to the cut a text needs before it picks a band: 0.05. A model cuts by a named fraction only
 * about, so a band that is exactly the needed cut would land on the limit or a little over it; with the margin the rewrite lands under.
 */
export const SHORTER_MARGIN = 0.05;
/** The fractions a re-ask for length can name, smallest first, each with the phrase that says it (half is said "half as long"). */
export const SHORTER_BANDS: readonly { fraction: number; phrase: string }[] = [
  { fraction: 0.1, phrase: 'a tenth' },
  { fraction: 0.2, phrase: 'a fifth' },
  { fraction: 0.25, phrase: 'a quarter' },
  { fraction: 0.33, phrase: 'a third' },
  { fraction: 0.5, phrase: 'half' },
];

/**
 * The last sentence of a length line: how much shorter the text must be, as the smallest band whose fraction is at least the cut the
 * text needs (1 - limit / length) plus SHORTER_MARGIN; "less than half as long" where even half is not enough. A model cannot count
 * characters, but it can cut a text by a named fraction. The epsilon keeps a cut that is exactly at a band's edge in that band.
 */
export function shorterSentence(length: number, limit: number): string {
  return `Write it ${shorterPhrase(length, limit)}.`;
}

/** The fraction a text must be cut by, as the words that follow "write it" (`shorterSentence` says them, and so does the shortening prompt). */
export function shorterPhrase(length: number, limit: number): string {
  const needed = 1 - limit / length + SHORTER_MARGIN;
  const band = SHORTER_BANDS.find((b) => b.fraction >= needed - 1e-9);
  if (band === undefined) return 'less than half as long';
  return band.phrase === 'half' ? 'about half as long' : `about ${band.phrase} shorter`;
}

/**
 * What a re-ask says after the provider called a reply unusable, where the reply parsed and the schema refused a text for its
 * length: the feedback block with one line for each such text, in the reply's order, saying which field, how long the text was (as
 * the schema checked it) and the limit. Quotes nothing the reply said. At most FEEDBACK_MAX lines, each once, the whole within
 * `room`; null where the issues name no such text (the reply is then asked for again as it was, as before).
 */
export function lengthFeedback(of: 'situation' | 'point' | 'fit', issues: readonly ReplyIssue[] | undefined, room: number): string | null {
  const lines = lengthLines(of, issues);
  while (lines.length > 0 && [FEEDBACK_HEAD, ...lines].join('\n').length > room) lines.pop();
  return lines.length === 0 ? null : [FEEDBACK_HEAD, ...lines].join('\n');
}

/** The length lines of a refusal: one for each text over its limit, in the reply's order, each once, at most FEEDBACK_MAX. */
function lengthLines(of: 'situation' | 'point' | 'fit', issues: readonly ReplyIssue[] | undefined): string[] {
  return [
    ...new Set(
      (issues ?? []).flatMap((i) =>
        i.code === 'too_big' && typeof i.length === 'number' && typeof i.maximum === 'number'
          ? [`- ${cut(`${fieldName(replyPath(of, i.path))}: this was ${i.length} characters; the limit is ${i.maximum}. ${shorterSentence(i.length, i.maximum)}`, FEEDBACK_LINE_MAX)}`]
          : [],
      ),
    ),
  ].slice(0, FEEDBACK_MAX);
}

/** How a re-ask that shows the refused reply opens: the line before the reply, and the head after it. */
export const SHOWN_LEAD = 'This is your own last reply, as the app read it:';
export const REASK_HEAD = 'That reply was not accepted. Write it again, keeping everything else as it is and changing only what is needed to fix this:';

/**
 * What a re-ask says: the reply as shown (one line), then the feedback, when the whole fits `room`; otherwise the
 * feedback alone, as `feedback` gives it, and never part of the reply. Null when there is nothing the model can act on.
 */
export function reaskText(findings: Finding[], shown: string, room: number): { text: string; shown: boolean } | null {
  return reaskLines(feedbackLines(findings), shown, room);
}

/**
 * The one way a re-ask shows a reply back, for the device's checks and for a reply refused for length alike: the lines of what was
 * wrong, with the reply as shown (one line) and the heads around it when the whole fits `room`; otherwise the lines alone under their
 * own head, and never part of the reply. Null when there is no line to tell.
 */
function reaskLines(lines: string[], shown: string, room: number): { text: string; shown: boolean } | null {
  if (lines.length === 0) return null;
  const whole = [SHOWN_LEAD, shown, REASK_HEAD, ...lines].join('\n');
  // Must charge the conversation slot as budget.ts newestLines does (the whole text's length), or a shown reply would be cut.
  if (whole.length <= room) return { text: whole, shown: true };
  return { text: [FEEDBACK_HEAD, ...lines].join('\n'), shown: false };
}

/**
 * What a re-ask says after the provider called a reply unusable: where the reply parsed and was refused for length alone (the provider
 * handed it back on `refusedForLength`), the same re-ask a refusal by the device's checks gets: the reply as `show` writes it, then
 * the length lines, when the whole fits `room`. Where it does not fit, or `show` cannot show it, or the provider handed no reply back
 * (a reply that did not parse, or was refused for anything besides length), the lines under their own head as `lengthFeedback` gives
 * them, cut to the room. Null where no text is named (the reply is then asked for again as it was).
 */
export function lengthReask(
  of: 'situation' | 'point' | 'fit',
  failure: { issues?: readonly ReplyIssue[]; refusedForLength?: unknown },
  show: ((reply: unknown) => string) | null,
  room: number,
): { text: string; shown: boolean } | null {
  const lines = lengthLines(of, failure.issues);
  if (lines.length === 0) return null;
  if (failure.refusedForLength !== undefined && show !== null) {
    let shown: string | null = null;
    try {
      shown = show(failure.refusedForLength);
    } catch {
      // A reply too far from the shape to be shown is not shown.
    }
    const said = shown === null ? null : reaskLines(lines, shown, room);
    if (said !== null && said.shown) return said;
  }
  const text = lengthFeedback(of, failure.issues, room);
  return text === null ? null : { text, shown: false };
}

/**
 * Where the texts a refusal for length alone names are in the reply as the model wrote it, each with the name the length lines give it,
 * its limit, its length as the schema checked it and the fraction it must be cut by. Null where that cannot be told: an issue that
 * is not a text over its limit, a path the issues could not name (`*`) or that holds no text, or two texts of the same name.
 */
function shortenItems(of: 'situation' | 'point' | 'fit'): Describe {
  return (issues, reply) => {
    const items: ShortenItem[] = [];
    for (const i of issues) {
      if (i.code !== 'too_big' || typeof i.length !== 'number' || typeof i.maximum !== 'number') return null;
      const text = textAt(reply, i.path);
      if (text === null) return null;
      items.push({ path: i.path, field: fieldName(replyPath(of, i.path)), limit: i.maximum, length: i.length, text });
    }
    return new Set(items.map((x) => x.field)).size === items.length ? items : null;
  };
}

/**
 * A fit reply as it is shown back: compact JSON of the values the prompt asks for, in its order, and nothing else the reply held. The
 * topic only where the call offered topics (a deal-only call's schema strips it, and the prompt does not ask for it).
 */
function shownFit(v: unknown, withTopic: boolean): string {
  const r = v as { deal_type?: unknown; topic?: unknown };
  return JSON.stringify({ deal_type: r.deal_type, ...(!withTopic || r.topic === undefined ? {} : { topic: r.topic }) });
}

/** A situation reply as it is shown back: compact JSON, its fields in the order the prompt names them. */
export function shownSituation(v: SituationReply): string {
  const fact = (f: SituationReply['facts'][keyof SituationReply['facts']]) => ({ question: f.question, text: f.text, matters: f.matters, why: f.why, who_knows: f.who_knows });
  return JSON.stringify({
    company: v.company,
    counterparty: v.counterparty,
    sizing: { stakes: v.sizing.stakes, complexity: v.sizing.complexity, reversibility: v.sizing.reversibility, time: v.sizing.time },
    ask: { text: v.ask.text },
    brief: v.brief,
    facts: Object.fromEntries(WORDS.map((w) => [w, fact(v.facts[w])])),
    most: v.most,
    advise: { audience: v.advise.audience, good_points: [...v.advise.good_points] },
    variant: { changed_fact: v.variant.changed_fact, still_holds: v.variant.still_holds, why: v.variant.why },
  });
}

/** A point reply as it is shown back: compact JSON, its fields in the order the prompt names them. */
export function shownPoint(v: WrittenPoint): string {
  const n = (x: { label: string; text: string }) => ({ label: x.label, text: x.text });
  return JSON.stringify({ question: v.question, key: n(v.key), second: n(v.second), ...(v.third ? { third: n(v.third) } : {}), reveal: v.reveal });
}

/**
 * A situation reply with `withoutMadeUp` over every field the learner reads (the ask, the brief, each fact's question, text
 * and why, the changed fact) and over the counterparty, which the title may take.
 */
export function situationWithoutMadeUp(v: SituationReply): SituationReply {
  const f = withoutMadeUp;
  const fact = (x: SituationReply['facts'][keyof SituationReply['facts']]) => ({ ...x, question: f(x.question), text: f(x.text), why: f(x.why) });
  return {
    ...v,
    ...(v.company === undefined ? {} : { company: f(v.company) }),
    counterparty: f(v.counterparty),
    ask: { ...v.ask, text: f(v.ask.text) },
    brief: f(v.brief),
    facts: Object.fromEntries(WORDS.map((w) => [w, fact(v.facts[w])])) as SituationReply['facts'],
    variant: { ...v.variant, changed_fact: f(v.variant.changed_fact) },
  };
}

/** A point reply with `withoutMadeUp` over every field the learner reads: the question, each label and the reveal. */
export function pointWithoutMadeUp(v: WrittenPoint): WrittenPoint {
  const label = (n: { label: string; text: string }) => ({ ...n, label: withoutMadeUp(n.label) });
  return { ...v, question: withoutMadeUp(v.question), key: label(v.key), second: label(v.second), ...(v.third ? { third: label(v.third) } : {}), reveal: withoutMadeUp(v.reveal) };
}

/**
 * How a step shows a refused reply: as `show` writes it, in the conversation slot, which may also use the room of the
 * slots in `lend` (the step leaves them empty: budget.ts refuses the loan otherwise).
 */
interface Shows<T> { show: (v: T) => string; lend: readonly Slot[] }

export type GenerateProgress = { step: 'situation' } | { step: 'point'; n: number; of: number };

/**
 * A target whose point could not be written, with the problems of the last reply refused. The
 * problems are full sentences with their paths, for the developer and the runner: they may quote
 * the refused reply, and are never shown to a learner or stored as scenario content.
 */
export interface Dropped { target: Target; problems: string[] }
/** How the device put a question right: its premise taken off, or the card's stem the model meant put in its place. */
export type Repaired = 'trimmed' | 'stem';
/**
 * A point whose question the device put right: `point` is its place among the kept points of the scenario, `habit` its
 * card, `failed` what the device would have told the model about its own question (the plain lines, quoting nothing the
 * model wrote but the words by which a question gives a fact away), and `how` how it was put right.
 */
export interface Fallback { point: number; habit: string; failed: string[]; how: Repaired }
/** A fallback as the loop notes it, by the plan's index of its point; `point` is set to its place among the points kept once all are written. */
type FallbackAt = Fallback & { target: number };
/**
 * What was written: the scenario, the targets it has a point for, in order, those it does not, each question the
 * device replaced with its card's own (none: empty), and the anchor's trigger line the situation was built on, with
 * what kind of line it is (null: the card had no line to give). `anchor` is not stored with the scenario.
 */
export interface Written {
  scenario: Scenario; targets: Target[]; dropped: Dropped[]; fallbacks: Fallback[]; anchor: AnchorChoice | null;
  /** The plan's index of each point kept, in the scenario's order (Task 60; a point given up leaves a gap). */
  places: number[];
}
/**
 * One model call, reported after it returns. `n` is the point's place in the plan, 1-based.
 * `ok`: the reply parsed and the device found no problem in it. `reason`: why the call failed, when
 * it did. `problems`: what the device found in the reply (for an unusable reply, the provider's sentence, and where the schema
 * refused a reply that parsed one `path: code` line per issue, `unusableProblems`),
 * as full sentences with their paths; they may quote the reply, and are for the developer and the
 * runner only, never shown to a learner or stored as scenario content. `trimmed`: the reply's question had a problem
 * and the device took its premise off; `stem`: the device put the card's stem the model meant in its place. `ok` and
 * `problems` are then of the point as put right, and `failed` is what the model's own question failed. `shown`: this call's
 * ask showed the model a refused reply. `resent`: this call's ask is the previous call's sent again unchanged (after an
 * unusable or truncated reply), shown or not. `shown && !resent` is a first showing. `title` (a situation that parsed): which
 * form the device's title took, the other side's name or the colleague's (`titleFor`). `madeUp`: the device took a word saying
 * a name is made up out of what the learner reads (`withoutMadeUp`); `ok` and `problems` are then of the reply as rewritten.
 */
export interface Attempt {
  step: 'fit' | 'situation' | 'point'; n?: number; ms: number; ok: boolean; reason?: FailReason; problems: string[];
  stem?: true; trimmed?: true; failed?: string[]; shown?: true; resent?: true; title?: TitleForm; madeUp?: true;
  /** This call follows a reply the provider refused for length alone and carried back: its ask showed that reply (`shown`) or, where it did not fit the room, only the length lines. Not set after any other refusal, nor for a resend after a reply that did not parse. */
  afterLength?: true;
  /**
   * This call's reply was refused for length alone and the shortening calls were made on it (`shortenReply`): how many, how many failed,
   * after which one the reply was within its limits (`within`) and whether it went on to the fresh ask (`fell`). The attempt is then of
   * the reply as mended, read and checked once as any reply is (`ok` and `problems` are of that check, which may hold a fault the
   * reply already had), or of the refusal that was left. Numbers and flags: no text.
   */
  shortened?: Shortening;
  /**
   * A "do less" point's attempt where its writer was given `LESS_EARLIER_LINE` (Task 63): the plan's index of each point whose reveal the line
   * holds, in the order shown, and of each left out for room (the earliest first), how many of each, and whether the anchor's point's reveal
   * is among those shown (ruling R-BM; null where none offered is the anchor's). Absent where no line was given (the point is shown first).
   */
  earlierReveals?: { shown: number[]; leftOut: number[]; shownCount: number; leftOutCount: number; anchorShown: boolean | null };
  /**
   * A point attempt whose key notice shares a run of five words with a fact the situation marks as not mattering (R-BI): the fact's word and the
   * run, for each. Recorded only, never a refusal: the point is checked, kept or asked again for other reasons alone. Absent where it found nothing.
   */
  restsOnNotMattering?: { fact: string; run: string }[];
  /** A situation attempt made after the plan fell back to telling the deciding circumstance in the brief (set on those attempts only). */
  fellBack?: true;
  /** A situation attempt of the one rewrite the clash check asked for (Task 69; set on those attempts only). */
  clash?: true;
  /** A situation attempt of a look-alike that carries the earlier text: how that text gave way to fit its room (`GivingWay`). */
  gave?: GivingWay;
}

/**
 * The situation as the learner sees it before any point exists: every field of the final scenario
 * that does not come from a point. No other field of the scenario is built from the points: the
 * kind, level and topics come from the plan, the rest from the situation, the id and the model.
 */
export type SituationDraft = Omit<Scenario, 'points'>;

export interface GenerateOptions {
  signal?: AbortSignal;
  onProgress?: (at: GenerateProgress) => void;
  onAttempt?: (a: Attempt) => void;
  /**
   * Called once when a fit call was made (a plan with a statement that does less and no flip, written with no situation handed over),
   * after its re-ask, if any: how many calls it took, what it chose and whether the drawn deal type and topic stood. Not called where no
   * call was made, nor where the call failed in a way that stops the writing.
   */
  onFit?: (report: FitReport) => void;
  /**
   * Called once, with the situation as soon as it has passed its step checks and before the first
   * point is asked for; never when the situation is refused. Every field it hands over equals the
   * same field of the scenario returned, when one is.
   *
   * The draft is not a scenario. The scenario may still be refused after it is handed over: too few
   * points written, or a problem with the whole. The draft must not be stored. It is called
   * synchronously; a promise rejected by an async callback is not caught.
   *
   * `situation` is the situation in the form the points are written against: pass it back as
   * `GenerateOptions.situation` to write the questions again without writing the situation again.
   */
  onSituation?: (draft: SituationDraft, situation: Situation) => void;
  /**
   * A situation already written and handed over by `onSituation`, for the same plan, content and id: no
   * situation call is made, and only the points are written. It goes through the situation step's own
   * checks first (its shape, the colleague the code chooses for the id, and every situation rule); one
   * that fails any of them is unusable, before any call. `onSituation` is not called again.
   */
  situation?: Situation;
  /**
   * Run the phrase check on a point shown before a "do less" point (`beforeShownFindings`: the phrases that say another point exists).
   * Default: `BEFORE_SHOWN_CHECKS_ON`, which is on (Task 59, ruled).
   */
  beforeShownChecks?: boolean;
  /**
   * The review pass after every point (Task 68, `reviewPass`): on a scenario whose "do less" point has a point shown before it, one call
   * that may give that point a new reveal. Default: `REVIEW_ON`, which is on. The app never sets it; the runner sets it from `TTT_REVIEW`.
   */
  review?: boolean;
  /**
   * Called once for every scenario that passed its checks, before it is handed back: what the review pass did (skipped, with why, where
   * it made no call). Not called where the writing failed before it, nor where the pass was cancelled.
   */
  onReview?: (report: ReviewReport) => void;
  /**
   * The clash check after the situation (Task 69, `clashCheck`): on a plan with a "do less" point, one call that reads the situation beside
   * the statement before it is handed over, and may have it rewritten once. Default: `CLASH_ON`, which is off (R-CD). The app never sets it; the
   * runner sets it from `TTT_CLASH`.
   */
  clash?: boolean;
  /**
   * Called once where the situation step ran and its situation passed its checks, before `onSituation`: what the clash check did (skipped,
   * with why, where it made no call). Not called where the situation was handed back (`situation`: no check is made then), nor where the
   * writing failed or was cancelled before it.
   */
  onClash?: (report: ClashReport) => void;
}

/**
 * A situation passed back to write the points against, checked as the situation step checks a reply: its shape
 * (tidied as a reply is), the colleague the code chose for this id, and every situation rule. The situation
 * as completed, or the problems that refuse it.
 */
function givenSituation(given: Situation, plan: GeneratePlan, content: Content, id: string): { situation: Situation } | { problems: string[] } {
  // The colleague a look-alike keeps is the earlier scenario's; any other plan's is the code's choice for this id.
  const colleague = castOf(plan, content)?.colleague ?? colleagueFor(id);
  const parsed = GivenSituationSchema.safeParse({ ...given, ask: { text: given.ask?.text } });
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => `${i.path.join('.') || '(situation)'}: ${i.message}`) };
  if (given.ask.name !== colleague.name || given.ask.role !== colleague.role) {
    return { problems: [`ask: names ${given.ask.name}, ${given.ask.role}; the colleague for this scenario is ${colleague.name}, ${colleague.role}`] };
  }
  // The fact that tells what decides the plan is the app's choice (`decidingFact`), kept as the one that matters most; whatever the
  // situation passed back says of it is not read. One written on the brief path after a fallback says so (`deciding_in`), and the
  // plan is then read on that path (generateScenario), so the app names no fact for it.
  const situation = decidingAsMost({
    ...withColleague(parsed.data, colleague),
    // The names the situation records (the schema leaves them out of the given shape): kept as given, and checked below.
    ...(typeof given.company === 'string' && given.company !== '' ? { company: given.company } : {}),
    ...(typeof given.other_side === 'string' && given.other_side !== '' ? { other_side: given.other_side } : {}),
    ...(decidingFact(plan) === null ? {} : { deciding: decidingFact(plan)! }),
    ...(given.deciding_in === 'brief' ? { deciding_in: 'brief' as const } : {}),
    // The deal type and topic the fit call chose, kept as given: `generateScenario` checks them again before applying them to the plan.
    ...(given.fitted !== undefined ? { fitted: given.fitted } : {}),
  });
  const problems = situationProblems(situation, plan, content, id, situationGave(plan, content, id));
  return problems.length > 0 ? { problems } : { situation };
}

/** A caller's callback, which may throw without stopping or changing the writing. */
function quietly<A>(f: ((a: A) => void) | undefined, a: A): void {
  try {
    f?.(a);
  } catch {
    // the caller's failure is the caller's own
  }
}

/**
 * The problems of an attempt whose reply was unusable: the provider's sentence, then, where the reply parsed and the schema refused it, one
 * `path: code` line per issue the result carries (at most twelve), so a reader of the attempt sees which field and which rule. The issue's
 * path and code only: never its value, a message that quotes it, or any text of the reply. For the attempt alone: a step's own return,
 * every ask and every rule are untouched.
 */
function unusableProblems(out: { message: string; issues?: readonly ReplyIssue[] }): string[] {
  return [out.message, ...(out.issues ?? []).map((i) => `${i.path || '(reply)'}: ${i.code}`)];
}

const CANCELLED = { ok: false, reason: 'cancelled', message: 'the call was cancelled' } as const;
const unusable = (message: string) => ({ ok: false as const, reason: 'unusable' as const, message });

/**
 * A result without the parsed reply a provider hands back on a refusal for length alone. That reply is for the one re-ask in the same
 * exchange and goes no further: a result that leaves a writing step never carries it.
 */
function withoutReply<T>(r: CallResult<T>): CallResult<T> {
  if (r.ok || !('refusedForLength' in r)) return r;
  const { refusedForLength: _reply, ...rest } = r;
  return rest;
}

/** A reply with part of it put right on the device, and what the device found in the part it replaced. */
type Fix = { failed: string[]; how: Repaired };
type Repair<T> = (v: T, findings: Finding[]) => ({ value: T } & Fix) | null;

/**
 * One step's calls: the request, re-asked with what was wrong while the device finds problems, each
 * call reported to `onAttempt`. The problems of each parsed reply are found once and remembered. With
 * `repair`, each parsed reply is first offered to it, and what it returns stands for the reply: it is
 * checked, reported (marked how it was put right), asked for again or kept in the reply's place. `fixed`
 * is the repair of the value kept, or null when the value kept was the reply as written. A re-ask shows the
 * value refused (as put right, when it was) through `shows`, when it fits (`reaskText`). `note` adds what the device
 * did with a parsed reply to its attempt. `prepare` rewrites every parsed reply first; a reply it changed is marked `madeUp`.
 * `set` then puts in what the device sets whatever the reply said (a look-alike's first question); it is not marked.
 */
async function step<T extends object>(
  p: Provider,
  req: StructuredRequest<T>,
  parts: Parts,
  findingsOf: (v: T) => Finding[],
  report: (a: Omit<Attempt, 'step' | 'n'>) => void,
  shows: Shows<T>,
  more: { repair?: Repair<T>; note?: (v: T) => Partial<Attempt>; prepare?: (v: T) => T; set?: (v: T) => T; loans?: readonly Lend[]; of: 'situation' | 'point' },
): Promise<{ result: CallResult<T>; problems: string[]; fixed: Fix | null }> {
  const { repair, note, prepare, set, loans = [], of } = more;
  const repaired = new WeakMap<T, Fix>();
  const found = new WeakMap<T, Finding[]>();
  // The user texts of the asks that showed a reply: an ask sent again unchanged after an unusable reply showed it too.
  const showing = new Set<string>();
  // Set by the decision to ask again after a reply the provider carried back as refused for length alone (`refusedForLength`), shown or
  // not: the next call takes it. Not matched by the ask's text, so a resend after a reply that did not parse is not marked.
  let afterLengthNext = false;
  // The previous call's ask, to mark one sent again unchanged.
  let previous: { system: string; user: string } | null = null;
  const findings = (v: T) => {
    if (!found.has(v)) found.set(v, findingsOf(v));
    return found.get(v)!;
  };
  const problems = (v: T) => findings(v).map((f) => f.problem);
  const watched: Provider = {
    id: p.id,
    model: p.model,
    // The dev build's recorder is told why a step asks again (`whyRefused` below), as every other call site tells it.
    ...(p.onReask ? { onReask: (why: ReAskReason) => p.onReask?.(why) } : {}),
    listModels: () => p.listModels(),
    text: (r) => p.text(r),
    structured: async <U,>(r: StructuredRequest<U>) => {
      const start = Date.now();
      let out = await p.structured(r);
      const ms = Date.now() - start;
      const again = previous !== null && previous.system === r.system && previous.user === r.user;
      previous = { system: r.system, user: r.user };
      const after = afterLengthNext;
      afterLengthNext = false;
      const flags = { ...(showing.has(r.user) ? { shown: true as const } : {}), ...(again ? { resent: true as const } : {}), ...(after ? { afterLength: true as const } : {}) };
      // A reply refused for length alone is mended by shortening calls before anything else is done with it: what comes back stands for
      // the writing call's own result, and goes on exactly as a fresh reply does.
      let shortened: Shortening | undefined;
      if (!out.ok && out.reason === 'unusable' && out.refusedForLength !== undefined) {
        const m = await shortenReply<U>(p, r, out as Extract<typeof out, { ok: false }> & { refusedForLength: unknown }, shortenItems(of));
        out = m.result;
        shortened = m.report;
      }
      if (out.ok) {
        const parsed = out.value as unknown as T;
        // What the device rewrites on every reply, before anything is checked: the rewritten reply stands for it.
        let value = prepare ? prepare(parsed) : parsed;
        const rewrote = prepare !== undefined && JSON.stringify(value) !== JSON.stringify(parsed);
        // What the device sets in place of the reply's own, before anything is checked: not a rewrite of what the model wrote.
        if (set) value = set(value);
        const fixed = repair?.(value, findings(value)) ?? null;
        if (fixed) {
          value = fixed.value;
          repaired.set(value, { failed: fixed.failed, how: fixed.how });
        }
        const list = problems(value);
        const marks = fixed ? { ...(fixed.how === 'trimmed' ? { trimmed: true as const } : { stem: true as const }), failed: fixed.failed } : {};
        // A mended reply is read and checked once, as a fresh reply is: this attempt is of that check, and says what the shortening did.
        const mark = shortened === undefined ? {} : { shortened };
        report({ ms, ok: list.length === 0, problems: list, ...marks, ...flags, ...note?.(value), ...(rewrote ? { madeUp: true as const } : {}), ...mark });
        // The value as put right stands for the reply: it is what is checked, kept, and shown on a re-ask.
        return { ...out, value: value as unknown as U };
      } else {
        report({ ms, ok: false, reason: out.reason, problems: out.reason === 'unusable' ? unusableProblems(out) : [], ...flags, ...(shortened === undefined ? {} : { shortened }) });
      }
      return out;
    },
  };
  // The prompt's own loans stay on a re-ask, beside the conversation's.
  const lend = [...loans, { to: 'conversation' as const, from: shows.lend }];
  const result = await structuredWithRetry(
    watched,
    req,
    (v) => findings(v).length > 0,
    (r, v) => {
      const said = reaskText(findings(v), shows.show(v), roomOf('conversation', shows.lend));
      if (said === null) return r;
      const next = { ...r, ...assemble({ ...parts, conversation: said.text }, { lend }) };
      if (said.shown) showing.add(next.user);
      return next;
    },
    // A reply the provider called unusable has no value of its own to show back; where the schema refused a text for its length, that
    // is said, and where that was all it refused the parsed reply the provider handed back is shown as a refused value is.
    (r, failure) => {
      if (failure.refusedForLength !== undefined) afterLengthNext = true;
      const said = lengthReask(of, failure, shows.show as (reply: unknown) => string, roomOf('conversation', shows.lend));
      if (said === null) return r;
      const next = { ...r, ...assemble({ ...parts, conversation: said.text }, { lend }) };
      if (said.shown) showing.add(next.user);
      return next;
    },
    // A reply refused for a letter from another script is told to the recorder as that; any other refusal as before.
    (v) => (findings(v).some((f) => f.says === OTHER_SCRIPT_PROBLEM) ? 'another script' : 'refused reply'),
  );
  return {
    result: withoutReply(result),
    problems: result.ok ? problems(result.value) : result.reason === 'unusable' ? [result.message] : [],
    fixed: result.ok ? repaired.get(result.value) ?? null : null,
  };
}

/**
 * The fit step: one small call that chooses the deal type and the topic a statement that does less is true of, for a plan that is due one
 * (`fitDue`). A value not on its list is asked for again once, in the told-only form; the drawn deal type and topic stand where the
 * second reply fails too, and where a reply is unusable or cut off (after the usual re-asks of such a reply). Any other failure of the
 * call is returned to stop the writing, as the situation step's is. Each call is reported as an attempt of step 'fit'.
 */
async function fitStep(
  p: Provider, plan: GeneratePlan, content: Content, id: string, call: { timeoutMs: number; signal: AbortSignal | undefined },
  onAttempt: (a: Attempt) => void, onFit: (r: FitReport) => void,
): Promise<{ plan: GeneratePlan; fitted?: NonNullable<Situation['fitted']> } | { fail: CallResult<never> }> {
  const offer = fitOffer(plan, content, id);
  const parts = fitParts(offer);
  const schema = (offer.topics.length > 0 ? FitSchema : FitDealSchema) as unknown as StructuredRequest<FitReply>['schema'];
  const drawn = { deal_type: plan.dealType, ...(plan.topics[0] === undefined ? {} : { topic: plan.topics[0] }) };
  let asked = 0;
  let spent = false;
  // The user texts of the asks that showed a refused reply; and whether the next call follows a reply refused for length alone.
  const showing = new Set<string>();
  let afterLengthNext = false;
  const watched: Provider = {
    id: p.id,
    model: p.model,
    listModels: () => p.listModels(),
    text: (r) => p.text(r),
    structured: async <U,>(r: StructuredRequest<U>) => {
      const start = Date.now();
      let out = await p.structured(r);
      asked++;
      const ms = Date.now() - start;
      const after = afterLengthNext;
      afterLengthNext = false;
      const flags = { ...(showing.has(r.user) ? { shown: true as const } : {}), ...(after ? { afterLength: true as const } : {}) };
      // The same road as the situation and a point: a reply refused for length alone is mended by shortening calls first.
      let shortened: Shortening | undefined;
      if (!out.ok && out.reason === 'unusable' && out.refusedForLength !== undefined) {
        const m = await shortenReply<U>(p, r, out as Extract<typeof out, { ok: false }> & { refusedForLength: unknown }, shortenItems('fit'));
        out = m.result;
        shortened = m.report;
      }
      if (out.ok) {
        const list = fitProblems(out.value as unknown as FitReply, offer).map((f) => f.problem);
        const mark = shortened === undefined ? {} : { shortened };
        onAttempt({ step: 'fit', ms, ok: list.length === 0, problems: list, ...flags, ...mark });
      } else onAttempt({ step: 'fit', ms, ok: false, reason: out.reason, problems: out.reason === 'unusable' ? unusableProblems(out) : [], ...flags, ...(shortened === undefined ? {} : { shortened }) });
      return out;
    },
  };
  const req: StructuredRequest<FitReply> = { purpose: 'fit', ...assemble(parts), schema, maxTokens: FIT_MAX_TOKENS, ...call };
  const result = await structuredWithRetry(
    watched,
    req,
    // One re-ask for a value off its list, whatever else was re-asked.
    (v) => {
      if (spent || fitProblems(v, offer).length === 0) return false;
      spent = true;
      return true;
    },
    (r, v) => ({ ...r, ...assemble({ ...parts, conversation: [FEEDBACK_HEAD, ...fitProblems(v, offer).map((f) => `- ${f.says}`)].join('\n') }) }),
    // A fit reply the provider called unusable for a value over its limit is told which value, how long it was and the limit.
    // Where that was all it refused, the reply is shown back with the lines, as a refused value is, when the whole fits.
    (r, failure) => {
      if (failure.refusedForLength !== undefined) afterLengthNext = true;
      const said = lengthReask('fit', failure, (v) => shownFit(v, offer.topics.length > 0), roomOf('conversation'));
      if (said === null) return r;
      const next = { ...r, ...assemble({ ...parts, conversation: said.text }) };
      if (said.shown) showing.add(next.user);
      return next;
    },
  );
  const stood = (why: NonNullable<FitReport['why']>) => {
    onFit({ asked, reasked: spent, chose: null, stood: true, drawn, why });
    return { plan };
  };
  if (!result.ok) {
    if (result.reason === 'unusable' || result.reason === 'truncated') return stood(result.reason);
    return { fail: result };
  }
  if (fitProblems(result.value, offer).length > 0) return stood('off_list');
  const chosen = fitChoice(result.value, offer);
  const fitted = { deal_type: chosen.dealType, ...(chosen.topic === undefined ? {} : { topic: chosen.topic }) };
  onFit({ asked, reasked: spent, chose: fitted, stood: false, drawn });
  return { plan: withFit(plan, chosen), fitted };
}

/**
 * The plan's "do less" point's depth as the stored point will hold it (`fromTarget`: the target's depth with the statement's words and
 * the deciding fact's id), for the clash check; null where the plan has no "do less" point.
 */
function lessDepth(plan: GeneratePlan, content: Content, situation: Situation): NonNullable<Scenario['points'][number]['depth']> | null {
  const t = plan.targets.find((x) => x.depth !== undefined);
  if (t?.depth === undefined) return null;
  return depthBlockOf(t.depth, statementProse(content, t.depth.statement), decidingFactId(situation) ?? undefined) ?? null;
}

/**
 * The clash check's one rewrite (Task 69), as the replay's Script C made it: the situation's first prompt with the re-ask in the
 * conversation slot, built as the situation step builds one (`reaskText` over the one clash finding, sent whole, with the kept reply
 * shown back where the whole fits the room; the prompt's loans and the conversation's, as on a re-ask). The app's structured call with its
 * usual re-asks of an unusable or cut-off reply only (each sent again unchanged; no shortening call): a reply the situation checks refuse
 * is not asked again. The reply is read as the step reads one (`situationWithoutMadeUp`, then `situationFrom`) and goes through every
 * situation check (`situationFindings`). Each call is reported as a situation attempt marked `clash`, and counted (`count`). The writing's
 * limit (`GENERATE_TIMEOUT_MS`, in `call`) and signal.
 */
async function rewriteSituation(a: {
  p: Provider; written: GeneratePlan; content: Content; id: string; parts: Parts; call: { timeoutMs: number; signal: AbortSignal | undefined };
  cast: Cast | null; colleague: Colleague; keptCast: Parameters<typeof situationFrom>[4]; kept: SituationReply;
  finding: Finding; count: () => void; onAttempt: (x: Attempt) => void;
  situationOf: (v: SituationReply) => Situation; draftOf: (s: Situation) => SituationDraft; signal: AbortSignal | undefined;
}): Promise<{ result: RewriteResult<Situation>; line: string; shown: boolean }> {
  const { p, written, content, id } = a;
  const loans = situationLoans(written, a.cast !== null);
  const said = reaskText([a.finding], shownSituation(a.kept), roomOf('conversation', loans.shows));
  if (said === null) throw new Error('the clash line gave no re-ask');
  const line = said.text.split('\n').pop()!;
  const lend: Lend[] = [...loans.prompt, { to: 'conversation', from: loans.shows }];
  const req: StructuredRequest<SituationReply> = {
    purpose: 'generate_scenario', ...assemble({ ...a.parts, conversation: said.text }, { lend }), schema: SituationSchema, maxTokens: SITUATION_MAX_TOKENS, ...a.call,
  };
  const deciding = decidingFact(written);
  const gave = a.cast ? situationGave(written, content, id) : null;
  const read = (reply: SituationReply) => {
    const v = situationWithoutMadeUp(reply);
    const from = situationFrom(v, a.colleague, written.dealType, deciding, a.keptCast);
    return { v, form: from.form, madeUp: JSON.stringify(v) !== JSON.stringify(reply), problems: situationFindings(from.situation, written, content, id, gave).map((f) => f.problem) };
  };
  let previous: { system: string; user: string } | null = null;
  const watched: Provider = {
    id: p.id,
    model: p.model,
    ...(p.onReask ? { onReask: (why: ReAskReason) => p.onReask?.(why) } : {}),
    listModels: () => p.listModels(),
    text: (r) => p.text(r),
    structured: async <U,>(r: StructuredRequest<U>) => {
      a.count();
      const start = Date.now();
      const out = await p.structured(r);
      const ms = Date.now() - start;
      const again = previous !== null && previous.system === r.system && previous.user === r.user;
      previous = { system: r.system, user: r.user };
      const flags = { clash: true as const, ...(said.shown ? { shown: true as const } : {}), ...(again ? { resent: true as const } : {}) };
      if (out.ok) {
        const got = read(out.value as unknown as SituationReply);
        a.onAttempt({ step: 'situation', ms, ok: got.problems.length === 0, problems: got.problems, title: got.form, ...flags, ...(got.madeUp ? { madeUp: true as const } : {}) });
      } else a.onAttempt({ step: 'situation', ms, ok: false, reason: out.reason, problems: out.reason === 'unusable' ? unusableProblems(out) : [], ...flags });
      return out;
    },
  };
  const r = await structuredWithRetry(watched, req);
  if (a.signal?.aborted) return { result: { kind: 'cancelled' }, line, shown: said.shown };
  if (!r.ok) return { result: { kind: 'failed', reason: r.reason, message: r.message }, line, shown: said.shown };
  const got = read(r.value);
  const situation = a.situationOf(got.v);
  // The situation as the check reads it, for the record; a refused rewrite that cannot be assembled has none.
  let after = '';
  try {
    after = situationAsRead(a.draftOf(situation) as Scenario);
  } catch {
    // recorded without it
  }
  if (got.problems.length > 0) return { result: { kind: 'refused', problems: got.problems, after }, line, shown: said.shown };
  return { result: { kind: 'kept', situation, after }, line, shown: said.shown };
}

/**
 * Writes a scenario for the plan: the situation in one call, then each point in one call, in
 * order. A reply with a problem is asked for again, twice at most, told what was wrong. A situation
 * that is still unusable refuses the scenario; a point that is still unusable is dropped, with its
 * last problems, and writing goes on with the next, unless it is the anchor's own point: then no
 * further call is made and the scenario is refused, naming the anchor and its last problems. Any
 * other failure of any call fails the scenario with its reason. The scenario is kept only if the
 * anchor's point and at least two points (or the plan's one) were written and the whole passes
 * every device check. The colleague who asks is chosen from
 * `id`. A plan the content cannot write, or whose anchor is not one of its targets, is unusable,
 * with no call. Nothing is stored, and this
 * never throws.
 */
export async function generateScenario(
  p: Provider,
  plan: GeneratePlan,
  content: Content,
  id: string,
  opts: GenerateOptions = {},
): Promise<CallResult<Written>> {
  const { signal } = opts;
  const onProgress = (at: GenerateProgress) => quietly(opts.onProgress, at);
  const onAttempt = (a: Attempt) => quietly(opts.onAttempt, a);
  let colleague = colleagueFor(id);
  let cast: Cast | null = null;
  let written: GeneratePlan;
  let parts: Parts;
  let anchor: AnchorChoice | null;
  try {
    written = planAsWritten(plan, content);
    // A look-alike keeps the earlier scenario's colleague, company and other side (look-alike.ts); the code sets the colleague.
    cast = castOf(written, content);
    if (cast !== null) colleague = cast.colleague;
    // A situation passed back that was written on the brief path after a fallback: its points are written on that path too.
    if (opts.situation?.deciding_in === 'brief' && situationPath(written) === 'fact') written = { ...written, decidingIn: 'brief' as const };
    // A situation handed back was written on the plan as the fit call chose it: the choice it carries is checked and applied, no call is made.
    if (opts.situation) written = withCarriedFit(written, opts.situation.fitted, content);
    if (written.lenses.length < written.targets.length) {
      return unusable(`This plan could not be written: it has ${written.lenses.length} lenses for ${written.targets.length} targets.`);
    }
    // The situation is built on the anchor's trigger: an anchor that is not a target would build it on another habit.
    if (!written.targets.some((t) => t.habit === written.anchor)) {
      return unusable(`This plan could not be written: its anchor "${written.anchor}" is not one of its targets.`);
    }
    // A flip is a change of one fact of a context: with no context there is nothing for it to change.
    if (written.flip !== undefined && written.context === undefined) {
      return unusable('This plan could not be written: it has a flip and no context.');
    }
    // A point where less is the call is stored with the context it is true in: with no context there is none to store.
    if (written.context === undefined && written.targets.some((t) => t.depth !== undefined)) {
      return unusable('This plan could not be written: it has a "do less" target and no context.');
    }
    // A scenario holds at most ORCHESTRATION.lessPerSession points where less is the call (the stored scenario's schema refuses more):
    // a plan with more is refused here, before any request, not after it is written whole (Task 63 review, R1-a).
    const lessCount = written.targets.filter((t) => t.depth !== undefined).length;
    if (lessCount > ORCHESTRATION.lessPerSession) {
      return unusable(`This plan could not be written: it has ${lessCount} "do less" targets; a scenario holds at most ${ORCHESTRATION.lessPerSession} points where less is the call.`);
    }
    // Reads every target's card and the anchor's, and the "do less" statement's words, so a card or a statement the content lacks
    // throws here, before any call.
    parts = situationParts(written, content, id);
    // Every statement a point is written or stored from: a "do less" target's (with each field its kind needs) and a basis's.
    for (const t of written.targets) {
      if (t.depth !== undefined) {
        // Held to the stored point's schema now (its kind the kind of its move, among the rest), not after every call is paid.
        const held = PointDepthSchema.safeParse(depthBlockOf(t.depth, statementProse(content, t.depth.statement)));
        if (!held.success) {
          const first = held.error.issues[0];
          throw new Error(`the statement "${t.depth.statement}" cannot make this point: ${first.path.join('.') || 'depth'}: ${first.message}`);
        }
      }
      if (t.ask?.basis !== undefined) statementProse(content, t.ask.basis.statement);
    }
    // The line situationParts gave, with its kind: the same choice, from the same plan, content and id.
    anchor = anchorChoice(written, content, id);
  } catch (e) {
    return unusable(`This plan could not be written: ${e instanceof Error ? e.message : String(e)}`);
  }
  const of = written.targets.length;
  const call = { timeoutMs: GENERATE_TIMEOUT_MS, signal };

  let situation: Situation;
  let fitted: Situation['fitted'];
  if (opts.situation) {
    // Written and handed over earlier: checked again as the situation step checks a reply, and no call made.
    const given = givenSituation(opts.situation, written, content, id);
    if ('problems' in given) return unusable(`The situation passed back could not be used: ${given.problems.join('; ')}`);
    situation = given.situation;
  } else {
    onProgress({ step: 'situation' });
    if (signal?.aborted) return CANCELLED;
    // The fit call comes first, inside the situation step as the learner sees it: the waiting screen has no step of its own for it.
    if (fitDue(written)) {
      let fitStepResult: Awaited<ReturnType<typeof fitStep>>;
      try {
        fitStepResult = await fitStep(p, written, content, id, call, onAttempt, (r) => quietly(opts.onFit, r));
      } catch (e) {
        return unusable(`This plan could not be written: ${e instanceof Error ? e.message : String(e)}`);
      }
      if ('fail' in fitStepResult) return fitStepResult.fail;
      if (signal?.aborted) return CANCELLED;
      written = fitStepResult.plan;
      fitted = fitStepResult.fitted;
      try {
        parts = situationParts(written, content, id);
      } catch (e) {
        return unusable(`This plan could not be written: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    /** The situation step for one plan, as it is to be written: every plan sends the same reply schema; the fact is the app's (`decidingFact`). */
    const writeSituation = (at: GeneratePlan, from: Parts, fellBack = false) => {
      const loans = situationLoans(at, cast !== null);
      const deciding = decidingFact(at);
      const kept = cast ? { dealType: cast.dealType, otherSide: cast.otherSide } : undefined;
      // How the earlier text gave way, on each situation attempt of a look-alike that carries it.
      const gave = cast ? situationGave(at, content, id) : null;
      return step<SituationReply>(
        p,
        { purpose: 'generate_scenario', ...assemble(from, { lend: loans.prompt }), schema: SituationSchema, maxTokens: SITUATION_MAX_TOKENS, ...call },
        from,
        (v) => situationFindings(situationFrom(v, colleague, at.dealType, deciding, kept).situation, at, content, id, gave),
        (a) => onAttempt({ step: 'situation', ...a, ...(fellBack ? { fellBack: true as const } : {}), ...(gave ? { gave } : {}) }),
        // The situation prompt leaves the point and answer slots empty: a refused situation may be shown in their room too (with a
        // context, the point slot's room is the scenario slot's, so in the answer slot's alone).
        { show: shownSituation, lend: loans.shows },
        { note: (v) => ({ title: situationFrom(v, colleague, at.dealType, deciding, kept).form }), prepare: situationWithoutMadeUp, loans: loans.prompt, of: 'situation' },
      );
    };
    let sr = await writeSituation(written, parts);
    if (signal?.aborted) return CANCELLED;
    // Where a fact was to tell what decides the plan and the writer failed its last re-ask, that one plan is written once more with the
    // circumstance in the brief, with the attempts a situation gets. The scenario records it (`deciding_in`).
    // Every way the last attempt can fail: an unusable reply, one cut off at the limit, or a kept reply with problems.
    const refusedAll = (!sr.result.ok && (sr.result.reason === 'unusable' || sr.result.reason === 'truncated')) || (sr.result.ok && sr.problems.length > 0);
    const fellBack = refusedAll && situationPath(written) === 'fact';
    if (fellBack) {
      written = { ...written, decidingIn: 'brief' };
      try {
        parts = situationParts(written, content, id);
      } catch (e) {
        return unusable(`This plan could not be written: ${e instanceof Error ? e.message : String(e)}`);
      }
      sr = await writeSituation(written, parts, true);
      if (signal?.aborted) return CANCELLED;
    }
    if (!sr.result.ok) return sr.result;
    if (sr.problems.length > 0) return unusable(`The written situation could not be kept: ${sr.problems.join('; ')}`);
    const keptCast = cast ? { dealType: cast.dealType, otherSide: cast.otherSide } : undefined;
    /** A situation reply as the step keeps one: read with the colleague, the deal type and the deciding fact, marked as the plan was written. */
    const situationOf = (v: SituationReply): Situation => ({ ...situationFrom(v, colleague, written.dealType, decidingFact(written), keptCast).situation, ...(fellBack ? { deciding_in: 'brief' as const } : {}), ...(fitted === undefined ? {} : { fitted }) });
    /** Assembled as the final scenario is, from the same situation, plan, id and model, with no point yet. */
    const draftOf = (s: Situation): SituationDraft => {
      const { points: _none, ...d } = assembleScenario(s, [], written, id, p.model, content);
      // What the good points rely on reads the situation alone, so the draft carries it as the scenario kept will (`withRelied`).
      return { ...d, advise: { ...d.advise, relies: reliedOn(d.advise.good_points, d) } };
    };
    const keptReply = sr.result.value;
    situation = situationOf(keptReply);
    let draft = draftOf(situation);
    // Task 69: the clash check, after the situation has passed its checks and before it is handed over (after that the learner is reading
    // it, and it cannot change). Never run on a situation handed back: the branch above makes no situation step.
    if (signal?.aborted) return CANCELLED;
    const checked = await clashCheck<Situation>({
      p, signal, on: opts.clash, draft, anchorLine: anchor?.line ?? null, depth: lessDepth(written, content, situation),
      rewrite: (finding, count) => rewriteSituation({ p, written, content, id, parts, call, cast, colleague, keptCast, kept: keptReply, finding, count, onAttempt, situationOf, draftOf, signal }),
    });
    if ('cancelled' in checked || signal?.aborted) return CANCELLED;
    quietly(opts.onClash, checked.report);
    if (checked.rewritten !== null) {
      situation = checked.rewritten;
      draft = draftOf(situation);
    }
    try {
      opts.onSituation?.(draft, situation);
    } catch {
      // the caller's failure is the caller's own
    }
  }

  // The points are written in the order they are shown, the plan's (Task 63; Task 60 wrote the "do less" points first). A point's index below
  // is the plan's (`i`), and so is its place in the order of writing. The scenario is stored in the plan's order.
  const order = [...written.targets.keys()];
  const checkBefore = opts.beforeShownChecks ?? BEFORE_SHOWN_CHECKS_ON;
  // Before any point is asked for: every point's prompt built in its smallest form, so that a plan whose prompt cannot fit its budget is
  // refused here, with the budget's own error, before anything is paid. A point in full: no question yet asked. A "do less" point with
  // points before it (Task 63): the line of the earlier reveals with one reveal, the latest, at the longest a reveal may be (a reveal is never
  // cut, and the latest is never left out), beside a question at its longest for each point before it, with the answer slot lent
  // (`LESS_POINT_LOAN`). The questions take no more than their share of the point slot whatever their length, so where this fits, every
  // prompt of the writing fits.
  // Where every prompt fits it changes nothing: the prompts are rebuilt as they are, with the questions and reveals already written, at each point.
  // After the abort check: a writing already cancelled resolves as cancelled, never with a budget error.
  if (signal?.aborted) return CANCELLED;
  for (const i of order) {
    const less = written.targets[i].depth !== undefined && i > 0;
    pointPrompt({ plan: written, content, situation, index: i, earlier: less ? Array.from({ length: i }, () => 'q'.repeat(QUESTION_MAX)) : [], reveals: less ? ['r'.repeat(REVEAL_MAX)] : [] });
  }
  /** The points written so far, in the order of writing. */
  const kept: { target: number; point: WrittenPoint }[] = [];
  const dropped: Dropped[] = [];
  const fallbacks: FallbackAt[] = [];
  for (const [begun, i] of order.entries()) {
    // The count of questions begun, which never goes back; `Attempt.n` is the plan's place (the same, now that the points are written in order).
    onProgress({ step: 'point', n: begun + 1, of });
    if (signal?.aborted) return CANCELLED;
    // The targets not yet written and not given up, apart from this one: what a check stands in for, and what is still to come.
    const pending = order.slice(begun + 1).sort((a, b) => a - b);
    /** The device's checks on a point in this place, against the points kept and with a stand-in for each still to be written: one call for every use below. */
    /** Set once a reply for this point was refused for pointing back at a sentence it was told to leave out (`pointsBackSays`): later replies for it are read for the same (Task 59). */
    let pointedBack: string | undefined;
    const checked = (point: WrittenPoint) => pointFindings({ point, target: i, situation, plan: written, content, kept, pending, ...(pointedBack === undefined ? {} : { pointedBack }) });
    const habit = written.targets[i].habit;
    // A look-alike's first point asks the device's question, set before the checks; it is never put right as a reply's would be.
    const contrast = i === contrastPoint(written);
    /**
     * A reply whose question has a problem is put right on the device, when it can be, in this order: a question with a
     * lead-in that tells has every sentence but its question's own taken off, when the question stands on its own
     * (lastSentenceTaken); a question that opens with a premise has the premise taken off, when what is left stands on its
     * own (trimTaken); otherwise the card's stem the model meant
     * (stemMeant) takes its place. Either is taken only if the point then has no problem on its question and no other
     * problem the reply did not already have; the reply's other problems stay, for the re-ask. A clean question is never
     * touched, and with neither, the reply is left as it was.
     */
    const repairFor: Repair<WrittenPoint> = (point, found) => {
      const onQuestion = (f: Finding) => /^points\.\d+\.question$/.test(f.path);
      const wrong = found.filter(onQuestion);
      if (wrong.length === 0) return null;
      const failed = [...new Set(wrong.flatMap((f) => (f.says === null ? [] : [f.says])))];
      const had = new Set(found.filter((f) => !onQuestion(f)).map((f) => f.problem));
      const fits = (question: string) =>
        checked({ ...point, question }).every((f) => !onQuestion(f) && had.has(f.problem));
      const context = `${situation.ask.text}\n${situation.brief}`;
      // The lead-in rule's finding is cut to the question's own sentence; the opening word's, at the premise's comma.
      const trims = [
        ...(wrong.some(isLeadIn) ? [lastSentenceTaken(point.question, context)] : []),
        ...(wrong.some((f) => isPremiseSays(f.says) && !isLeadIn(f)) ? [trimTaken(point.question, context)] : []),
      ];
      for (const trimmed of trims) if (trimmed !== null && fits(trimmed)) return { value: { ...point, question: trimmed }, failed, how: 'trimmed' };
      const stem = stemMeant(point.question, shownStems(content.habit(habit)));
      if (stem !== null && fits(stem)) return { value: { ...point, question: stem }, failed, how: 'stem' };
      return null;
    };
    /**
     * Ruling R-1: within this point's asks, the texts of notices refused as a repeat (`refusedRepeatTexts`), each with its
     * label and the notices of the reply it was refused in. A later reply that holds one of those texts under another label is refused for it.
     * The reply it came from is not held to it (the same reply checked again after a repair of its question, or sent back
     * unchanged, is refused by the repeat rule itself). It lives in this loop's body: it never reaches another point or scenario.
     */
    const refused = new Map<string, { from: string; label: string }>();
    const noticesSaid = (v: WrittenPoint) => JSON.stringify([v.key, v.second, v.third ?? null]);
    const findingsFor = (point: WrittenPoint): Finding[] => {
      // The device's own question is the reviewed line: no rule that judges a model's wording is held to it (deviceQuestionExempt).
      const own = deviceQuestionExempt(checked(point), contrast ? i : -1);
      const said = noticesSaid(point);
      const earlier = new Map([...refused].filter(([, r]) => r.from !== said).map(([t, r]) => [t, r.label] as const));
      for (const r of refusedRepeatTexts(point, own)) if (!refused.has(r.text)) refused.set(r.text, { from: said, label: r.label });
      // The phrase check on a point shown before a "do less" point: on its question, labels, notice texts and reveal.
      const before = checkBefore ? beforeShownFindings(point, i, toldBefore(written, content, i)) : [];
      for (const f of own) {
        const words = pointsBackWordsOf(f.says);
        if (words !== null) pointedBack = words;
      }
      return [...own, ...before, ...keptRefusedFindings(point, i, earlier)];
    };
    // A point is shown, as already asked, the questions of the points shown before it that are already written, in the plan's order; a "do
    // less" point also their reveals (Task 63: `LESS_EARLIER_LINE`), whole, those left out for room left out from the earliest.
    const before = kept.filter((k) => k.target < i).sort((a, b) => a.target - b.target);
    const args: PointArgs = { plan: written, content, situation, index: i, earlier: before.map((k) => k.point.question), reveals: before.map((k) => k.point.reveal), revealsAt: before.map((k) => k.target) };
    const built = pointBuilt(args);
    const pp = built.parts;
    // On each attempt of a "do less" point given the line: which earlier points' reveals it holds and which were left out, by the plan's index.
    const shownReveals = built.reveals?.line ? {
      earlierReveals: {
        shown: built.reveals.shown.map((n) => before[n].target), leftOut: built.reveals.leftOut.map((n) => before[n].target),
        shownCount: built.reveals.shown.length, leftOutCount: built.reveals.leftOut.length, anchorShown: built.reveals.anchorShown,
      },
    } : {};
    const pr = await step<WrittenPoint>(
      p,
      // A "do less" point given the line borrows the answer slot for its point part (`LESS_POINT_LOAN`), on its re-asks too (`loans`).
      { purpose: 'generate_point', ...assemble(pp, { lend: built.lend }), schema: WrittenPointSchema, maxTokens: POINT_MAX_TOKENS, ...call },
      pp,
      // The point is checked in the place it would take: after the points kept, before those to come.
      findingsFor,
      (a) => onAttempt({ step: 'point', n: i + 1, ...a, ...shownReveals }),
      // A point prompt fills its other slots: a refused point is shown in the conversation slot's own room.
      { show: shownPoint, lend: [] },
      {
        repair: contrast ? undefined : repairFor,
        prepare: pointWithoutMadeUp,
        loans: built.lend,
        // R-BI: a key notice resting on a fact marked as not mattering is no refusal; each attempt of the point records it, refused or kept.
        note: (v) => {
          const rests = pointNotMattering({ point: v, target: i, situation, plan: written, content, kept, pending });
          return rests.length > 0 ? { restsOnNotMattering: rests } : {};
        },
        of: 'point', ...(contrast ? { set: (v: WrittenPoint) => ({ ...v, question: CONTRAST_QUESTION }) } : {}) },
    );
    if (signal?.aborted) return CANCELLED;
    if (!pr.result.ok && pr.result.reason !== 'unusable') return pr.result;
    if (!pr.result.ok || pr.problems.length > 0) {
      dropped.push({ target: written.targets[i], problems: pr.problems });
      // The anchor's own point is required (below): once it is dropped and no later target is on the anchor's habit, every
      // further call would be paid for nothing.
      // Stop when no point kept and no target still to be written is on the anchor's habit: then the scenario cannot be kept, and every call from here on is paid for nothing.
      const onAnchor = (k: number) => written.targets[k].habit === written.anchor;
      if (habit === written.anchor && !kept.some((k) => onAnchor(k.target)) && !pending.some(onAnchor)) break;
      // The situation and its context were built for the "do less" point: without it, nothing further is asked for.
      if (written.targets[i].depth !== undefined && written.context !== undefined) break;
      continue;
    }
    if (pr.fixed) fallbacks.push({ point: 0, target: i, habit, ...pr.fixed });
    kept.push({ target: i, point: pr.result.value });
  }

  // A situation built under a context for a "do less" point is not kept without that point, whatever else was written.
  const less = dropped.find((d) => d.target.depth !== undefined);
  if (less !== undefined && written.context !== undefined) {
    return unusable(`The "do less" point on "${less.target.habit}" could not be written, and a scenario built for it is not kept without it${less.problems.length > 0 ? `: ${less.problems.join('; ')}` : '.'}`);
  }
  // The situation is built on the anchor's trigger, and a look-alike is offered by its habit's name: a scenario with
  // no point on the anchor is not kept, for every plan.
  if (!kept.some((k) => written.targets[k.target].habit === written.anchor)) {
    const last = dropped.find((d) => d.target.habit === written.anchor)?.problems ?? [];
    return unusable(`The point on the anchor "${written.anchor}" could not be written, and a scenario is not kept without it${last.length > 0 ? `: ${last.join('; ')}` : '.'}`);
  }
  const least = Math.min(2, of);
  if (kept.length < least) {
    return unusable(`Only ${kept.length} of ${of} points could be written; a scenario needs at least ${least}.`);
  }
  // Stored in the plan's order, whatever the order of writing (Task 60).
  const inPlan = [...kept].sort((a, b) => a.target - b.target);
  const targets = inPlan.map((k) => written.targets[k.target]);
  // The anchor stays as it was: it names the habit the situation was built on, and its own point is always kept.
  const keptPlan: GeneratePlan = { ...written, targets };
  // Stored on the scenario in every build (the development record of attempts is not): planned minus written is what could not be written.
  // The model that wrote the earlier scenario the writer was given, where one is recorded: the label names both when they differ (label A).
  const earlierModel = tidy(earlierOf(content, written.contrastWith)?.generator_model ?? '');
  const whole: Scenario = {
    ...assembleScenario(situation, inPlan.map((k) => k.point), keptPlan, id, p.model, content), points_planned: of,
    ...(earlierModel === '' ? {} : { earlier_model: earlierModel }),
  };
  // What the writer was given of the earlier text (the plan as written: the kept plan has fewer targets, which the situation prompt never saw).
  const gave = cast ? situationGave(written, content, id) : null;
  const problems = generatedProblems(whole, content, keptPlan, gave);
  if (problems.length > 0) return unusable(`The written scenario could not be kept: ${problems.join('; ')}`);
  // Task 68: the review pass, after every point and the whole scenario's check and before the scenario is handed back to be saved (nothing
  // is stored before then). It may change the "do less" point's reveal and nothing else; whatever it does, the scenario stands.
  if (signal?.aborted) return CANCELLED;
  const started = Date.now();
  const reviewed = await reviewPass({
    // The pass's calls keep their own limit (`REVIEW_TIMEOUT_MS`), not the writing's: only the signal is passed on.
    p, scenario: whole, call: { signal }, describe: shortenItems('point'), on: opts.review,
    content, plan: keptPlan, situation, points: inPlan.map((k) => k.point), gave,
  }).catch((e: unknown) => ({
    // A throw before the pass reached its calls (the pass catches its own calls' throws): the scenario stands as written, and the throw is recorded.
    scenario: whole,
    report: { ran: true, outcome: 'refused' as const, why: 'call failed (threw)', reasked: false, problems: [e instanceof Error ? e.message : String(e)], ms: Date.now() - started, calls: 0 },
  }));
  if ('cancelled' in reviewed || signal?.aborted) return CANCELLED;
  quietly(opts.onReview, reviewed.report);
  // What each point and the good points rely on, read from the texts as they are kept (Task 20): the colleague gives those facts.
  const scenario = withRelied(reviewed.scenario);
  // Each repair's `point` is its place among the points kept, as it was; the dropped are listed in the order they were given up.
  const places = inPlan.map((k) => k.target);
  return {
    ok: true,
    value: {
      scenario, targets, dropped, anchor, places,
      fallbacks: fallbacks.sort((a, b) => a.target - b.target).map(({ target, ...f }) => ({ ...f, point: places.indexOf(target) })),
    },
  };
}
