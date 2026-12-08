import { SAYS_WRONG as BANNED } from '@/engine/verdict';
import type { Content } from '@/content/load';
import { ScenarioSchema } from '@/content/schema';
import type { TriggerKind, TriggerMark } from '@/content/orchestration';
import type { HabitCard, Point, Scenario } from '@/content/schema';
import { STOP_WORDS } from '@/content/index-cards';
import { BudgetError, MAX_ANSWER_CHARS, MAX_QUESTION_CHARS } from '@/engine/budget';
import { isPlaceName } from '@/engine/own/identify';
import { CONTEXT_SAYS } from '@/engine/context';
import { assembleScenario, CHANGED_FACT_MIN, CONTRAST_QUESTION, contrastPoint, decidingFact, lessTarget, pickOtherFor, promptStems, QUESTION_MAX, shownDimensions, situationPath, standsIn, statementProse, tidy, WORDS } from '@/engine/generate-shape';
import { castOf } from '@/engine/look-alike';
import type { Situation, WrittenPoint } from '@/engine/generate-shape';
import { ENDING_FOR_MODEL, type Ending } from '@/engine/ladder';
import { LEAD_OPENING, LESS_REVEAL_MAX, tipIn } from '@/engine/less-point';
import { realNameIn } from '@/engine/names';
import { otherScriptProblem } from '@/engine/script-check';
import { COLLEAGUE_NAMES, COLLEAGUE_ROLES } from '@/engine/variety';
import type { GeneratePlan, Target } from '@/engine/picker';
import { asksNothingOfTheOtherSide, keepsSomething } from '@/content/depth';
import { acknowledgePrompt, draftNotePrompt, fit, hasNothingEntry, matchFactPrompt, nothingEntryOverflow, readAnswerPrompt, variantPrompt } from '@/engine/prompts';
import { wordsOf as wordsFor } from '@/engine/shorten';
// The word and figure rules, and `reliedOn`, live in a leaf with no provider code (the route table reads with them); re-exported here.
import {
  capitalized, FIGURE_TOKEN, figuresOf, figuresWithCompounds, holdsAsWord, keysWithParts, PRESUPPOSED_LETTERS, reliedOn, sameForm, sameWord, tokens, type Token,
} from '@/engine/relied-on';
export { reliedOn, RELIES_WORDS_MIN, sameForm, sameWord, tokens } from '@/engine/relied-on';

/**
 * The device's checks on a written scenario: whether it may be kept. No model call; every rule is
 * a plain test of the scenario's own text against the content and the plan. A scenario is written
 * in steps (the situation, then each point), and each step is checked as it comes: the step checks
 * and the check on the whole run the same rules over the same assembled scenario, so they agree.
 */

type Located = [path: string, text: string];

/**
 * One thing the device found wrong with a reply. `problem` is the full sentence, led by the path
 * it names; it may quote the reply, and is for the developer and the runner only. `says` is the
 * same for the model when it is asked again, in plain words that quote nothing it wrote, with four exceptions: a name only
 * the ask uses (the model cannot fix "which name" unseen), for a repeated label the earlier point's label it repeats
 * (kept already, not this reply's text), and, for a question that gives a fact away (the run it shares with a fact, the
 * words of a fact it carries, and the sentence beside it that tells), the words of that question that do it, as the question
 * wrote them and at most QUOTE_MAX characters, with the instruction to leave them out. It is
 * null when the model cannot act on it (a prompt that does not fit its slot, a field the code
 * sets). `path` names the field `says` is about, unless `field` is given: a finding about the whole point whose `says` is about one of
 * its texts (a point too long for the reading prompt: the text to shorten) keeps the point's path, so no rule that reads a text's path
 * (the question's repair, the device's own question) takes it for one about that text, and names the text in `field`.
 */
/**
 * `whole`: the line goes to the writer whole, not cut to FEEDBACK_LINE_MAX (generate.ts). Set on one finding only: the clash check's line
 * (Task 69, `clashFinding`); every other line keeps the cap.
 */
export interface Finding { path: string; problem: string; says: string | null; field?: string; whole?: true }

const found = (path: string, problem: string, says: string | null): Finding => ({ path, problem: `${path}: ${problem}`, says });
/** A problem already written in full (the loader's), which the model cannot act on. */
const given = (problem: string): Finding => ({ path: '', problem, says: null });

/** The notices in the order the point reply writes them ("key", "second", "third"). */
const NOTICE_NAMES = ['the first notice', 'the second notice', 'the third notice'];
const FIELD_NAMES: Record<string, string> = {
  title: 'the title',
  ask: "the ask's text",
  'ask.text': "the ask's text",
  brief: 'the brief',
  'variant.changed_fact': "the variant's changed_fact",
  'variant.why': "the variant's why",
  'advise.audience': "the advise's audience",
  company: "the reply's company",
  counterparty: "the reply's counterparty",
  // The fit call's two values.
  deal_type: "the reply's deal_type",
  topic: "the reply's topic",
};

/**
 * A field of a written scenario in plain words, for the model, pointing at the field of its reply
 * that holds it: "the brief", "the who fact's text", "the first notice's label".
 */
export function fieldName(path: string): string {
  const fact = /^(facts|suggestions)\.(\d+)\.(\w+)$/.exec(path);
  if (fact) {
    const word = WORDS[Number(fact[2])] ?? 'one';
    // A suggestion's text is the fact's question as the reply wrote it.
    return `the ${word} fact's ${fact[1] === 'suggestions' ? 'question' : fact[3]}`;
  }
  const notice = /^points\.\d+\.notices\.(\d+)\.(label|text)$/.exec(path);
  if (notice) return `${NOTICE_NAMES[Number(notice[1])] ?? 'a further notice'}'s ${notice[2]}`;
  // A finding about a whole notice, its label and its text together.
  const whole = /^points\.\d+\.notices\.(\d+)$/.exec(path);
  if (whole) return NOTICE_NAMES[Number(whole[1])] ?? 'a further notice';
  const part = /^points\.\d+(?:\.(question|reveal))?$/.exec(path);
  if (part) return part[1] ? `the ${part[1]}` : 'the point';
  const good = /^advise\.good_points\.(\d+)$/.exec(path);
  if (good) return `the advise's good_points, item ${Number(good[1]) + 1}`;
  return FIELD_NAMES[path] ?? 'the reply';
}

/** Every string of the situation the model wrote, with its path. Defensive: a malformed scenario yields what it has. */
function situationStrings(s: Scenario): Located[] {
  const out: Located[] = [];
  const add = (path: string, v: unknown) => void (typeof v === 'string' && out.push([path, v]));
  add('title', s.title);
  add('ask.name', s.ask?.name);
  add('ask.role', s.ask?.role);
  add('ask.text', s.ask?.text);
  add('brief', s.brief);
  s.facts?.forEach((f, i) => ['text', 'why', 'who_knows'].forEach((k) => add(`facts.${i}.${k}`, (f as Record<string, unknown>)[k])));
  s.suggestions?.forEach((g, i) => add(`suggestions.${i}.text`, g.text));
  add('advise.audience', s.advise?.audience);
  s.advise?.good_points?.forEach((g, i) => add(`advise.good_points.${i}`, g));
  add('variant.changed_fact', s.variant?.changed_fact);
  add('variant.why', s.variant?.why);
  return out;
}

/** Every string of one point the model wrote, with its path. */
function pointStrings(p: Point, i: number): Located[] {
  const out: Located[] = [];
  const add = (path: string, v: unknown) => void (typeof v === 'string' && out.push([path, v]));
  add(`points.${i}.question`, p.question);
  p.notices?.forEach((n, j) => {
    add(`points.${i}.notices.${j}.label`, n.label);
    add(`points.${i}.notices.${j}.text`, n.text);
  });
  add(`points.${i}.reveal`, p.reveal);
  return out;
}

/** The strings the learner reads, where the mentor-copy rules apply. Notice texts and advise points are never shown. */
const LEARNER_READ = /^(title|ask\.text|brief|facts\.\d+\.(text|why)|suggestions\.\d+\.text|points\.\d+\.(question|notices\.\d+\.label|reveal)|variant\.changed_fact)$/;
/** A notice text about the learner, not the situation. */
const ABOUT_LEARNER = /^\s*learner\b|\bthe\s+learner\b/i;
/**
 * The forms of the three refusals of Task 36, which a runner that cannot import this file counts by (the app's own tests pin that its real
 * refusals have them): a look-alike's named fact that is the earlier scenario's fact unchanged; its brief, where the brief tells the new
 * circumstance, that is the earlier brief unchanged; and a text that speaks of an earlier version or of the learner.
 */
export const UNCHANGED_FACT_FORM = /^facts\.\d+\.text: the named \w+ fact is the earlier one unchanged$/;
export const UNCHANGED_BRIEF_FORM = /^brief: the brief is the earlier one unchanged$/;
export const SPEAKS_OF_EARLIER_FORM = /^[\w.]+: speaks of an earlier version of this situation; /;
export const SPEAKS_OF_LEARNER_FORM = /^[\w.]+: speaks about the learner; this is said to the learner$/;

/** The phrases by which a written text refers to the earlier scenario of a look-alike (whole words, any case, white space between words as any run of it). */
export const EARLIER_PHRASES: readonly string[] = [
  'the earlier version', 'the earlier situation', 'the earlier scenario', 'the previous version', 'the previous situation', 'the previous scenario', 'look-alike', 'lookalike',
];
const SPEAKS_OF_EARLIER = new RegExp(`(?<![\\p{L}\\p{N}])(?:${EARLIER_PHRASES.map((p) => p.replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
/** What a text that refers to the earlier scenario is told, to the developer and to the model. */
export const SPEAKS_OF_EARLIER_SAYS = 'speaks of an earlier version of this situation; write it as the situation stands, with no word of an earlier one';
/** The learner-visible fields of a written situation that the rule on an earlier version reads: the brief, the message, a fact's text and gloss, a suggested question, the changed fact. */
const EARLIER_SITUATION_PATHS = /^(brief|ask\.text|facts\.\d+\.(text|why)|suggestions\.\d+\.text|variant\.changed_fact)$/;
/**
 * A text in the mentor's own voice that speaks about the learner: "the learner" (or "a", "an", "each", "this", "that" learner, with or
 * without "'s"), or a text that begins with the word ("Learner identified the risk"). The word elsewhere ("50,000 concurrent learners",
 * the learner capacity a deal needs) is a deal's own and is left alone: the records of a learning-product deal use it so.
 */
const SPEAKS_OF_LEARNER = /(?:(?<![\p{L}\p{N}])(?:the|a|an|each|this|that)\s+learner|^\s*learners?)(?:['’]s)?(?![\p{L}\p{N}])/iu;
/** What a reveal, a notice or a gloss that speaks about the learner is told, to the developer and to the model. */
export const SPEAKS_OF_LEARNER_SAYS = 'speaks about the learner; this is said to the learner';
// A question that refers to something the LEARNER said or did earlier, by its form: "your answer", "what you said", "would you change
// your advice", "how would your advice change", "given your earlier answer", or one that opens by asking whether they did something.
// An answer someone IN THE DEAL needs or gave ("what does each need from the answer", "who needs the answer first", "the vendor's
// answer") is not the learner's, and "answer" alone is no mark. Nor is the learner's answer-to-be where it is only waited on or acted on:
// "what does your answer need to make happen", "once he reads your answer", "which assumptions would change your advice".
const THING = 'answer|reply|response|advice|recommendation|proposal|suggestion';
/** What the learner may have made besides an answer (a call, a view, a draft): named only with "earlier", "given your" and the like. */
const MADE = `${THING}|call|position|view|draft|markup|redline|memo|note|email|plan|conclusion`;
/** An auxiliary of the present, the future or a modal: "does", "will", "would" ... Never "did", "had", "was". */
const NOW_AUX = '(?:will|would|should|must|can|could|may|might|shall|does|do)';
/** The verbs of what the learner already said, wrote or gave (a closed list of English verbs). */
const SAID_VERBS ='said|wrote|written|advised|proposed|suggested|recommended|answered|replied|responded|concluded|argued|told|offered|decided|drafted|raised|given|shared';
/**
 * A word between an auxiliary and its verb ("will EACH need", "do the lender and the buyer each need"): anything but a past auxiliary
 * ("did", "had", "was", "have": a modal perfect is past) and anything but a verb of what was already said or given ("given what you
 * said yesterday", "who you told earlier", "who read what you wrote"): those words show the answer was given, and they must stay
 * where the forms for a given answer can read them.
 */
const BETWEEN = `(?:(?!(?:did|had|was|were|has|have|having|${SAID_VERBS}|sent|made|gave)\\b)[\\p{L}'’]+,?\\s+)`;
/** An auxiliary of the present, the future or a modal, or the future "is going to", "are likely to", "is about to": never past. */
const FUTURE_AUX = `(?:${NOW_AUX}|(?:is|are|am)\\s+${BETWEEN}{0,6}(?:going|likely|about|due|set|supposed)\\s+to)`;
/** A little word between "you" and a verb of the past ("you just gave", "you've already given", "you had proposed"). */
const BEFORE_VERB = "(?:just|already|earlier|previously|then|first|originally|also|actually|really|have|had|'ve|’ve|'d|’d)";
/** "you", "you've", "you'd", with up to two of those little words after it. */
const YOU_THEN = `you(?:'ve|’ve|'d|’d)?(?:\\s+${BEFORE_VERB}){0,2}`;
/** The verbs of forming an answer, in their base form: after "before you" (see `WAITED_ON`) the answer is yet to be given. A closed list. */
const FORMING_VERBS = 'shape|give|frame|write|settle|form|send|draft|offer|finalize|finalise|make|decide|prepare|put\\s+together|set\\s+out|deliver';
/**
 * Where the learner's answer is only awaited or acted on, never presupposed, and the verb is of the present, the future or a modal:
 * "needs", "reads", "takes ... your answer" (the "s" form of the verb stands alone), or the plain verb after "does", "will", "would" ...
 * ("what would Ingrid need from your advice to say yes"). A past form ("what DID the lender need from your answer", "how did the buyer
 * react to your advice") is not here, and is refused. The span is taken out of the question before it is read.
 */
const WAITED_ON: readonly RegExp[] = [
  new RegExp(`\\b(?:needs|reads|reaches|hears|gets|receives|takes|accepts|acts on|reacts to|responds to)(?:\\s+(?:from|in))?\\s+your\\s+(?:${THING})\\b`, 'gi'),
  new RegExp(`\\b${FUTURE_AUX}\\s+${BETWEEN}{0,8}?(?:need|read|reach|hear|get|receive|take|accept|act on|react to|respond to)(?:\\s+(?:from|in))?\\s+your\\s+(?:${THING})\\b`, 'giu'),
  new RegExp(`\\byour\\s+(?:${THING})\\s+needs\\b`, 'gi'),
  new RegExp(`\\b${NOW_AUX}\\s+your\\s+(?:${THING})\\s+need\\b`, 'gi'),
  /\b(?:would|will|could|might|may|can)\s+(?:then\s+|actually\s+|really\s+|ever\s+)?change\s+your (?:answer|reply|response|advice|recommendation|proposal|suggestion)\b/gi,
  // "what would make you change your advice": a change that is yet to come
  new RegExp(`\\b(?:would|will|could|might|may|can)\\s+(?:\\p{L}+\\s+)?make\\s+you\\s+change\\s+your\\s+(?:${THING})\\b`, 'giu'),
  // "before you give Diego your recommendation": it is yet to be given. "put" is past as much as present, so it counts only after "before",
  // "until", "once" and "when"; after "after" it is given ("after you put your recommendation to Ingrid").
  new RegExp(`\\b(?:before|until|once|when)\\s+you\\s+(?:give|send|offer|make|deliver|share|draft|write|put)\\b[^?;.,]{0,40}?\\byour\\s+(?:${THING})\\b`, 'gi'),
  // "before you shape your advice": a verb of forming an answer, in its base form (a closed list), straight after "you" or after "go on to", "start to"
  // or "begin to", is yet to be given. No past form, no adverb or modal before the verb, and no other verb passes by this form.
  new RegExp(`\\bbefore\\s+you\\s+(?:(?:go\\s+on|start|begin)\\s+to\\s+)?(?:${FORMING_VERBS})\\b[^?;.,]{0,40}?\\byour\\s+(?:${THING})\\b`, 'gi'),
  new RegExp(`\\bafter\\s+you\\s+(?:give|send|offer|make|deliver|share|draft|write)\\b[^?;.,]{0,40}?\\byour\\s+(?:${THING})\\b`, 'gi'),
];
/** A speech verb of the past after "if you" ("if you answered now"): an answer not yet given, put as a supposition. Taken out before the question is read. */
const SUPPOSED: RegExp = /\b(?:if|suppose|supposing|imagine|as if)\s+(?:that\s+)?you\s+(?:said|wrote|answered|replied|responded|advised|proposed|suggested|recommended|told|offered|decided|gave)\b/gi;
/** What the learner said, wrote, advised or proposed: the forms that presuppose it was already given. */
const SAID_EARLIER: readonly RegExp[] = [
  // "what you said", "you just said", "you've already advised", "you'd proposed", "the reply you drafted" (a speech verb after "you")
  new RegExp(`\\b${YOU_THEN}\\s+(?:${SAID_VERBS})\\b(?!\\s+(?:that\\s+)?you\\b)`, 'iu'),
  /\bdid you\s+(?:say|write|advise|propose|suggest|recommend|answer|reply|respond|conclude|argue|tell|offer|decide)\b/i,
  // "the answer you gave", "the point you made earlier", "the advice you just gave": what the learner gave, made, sent or offered
  new RegExp(`\\b(?:${MADE}|point)\\s+(?:that\\s+)?${YOU_THEN}\\s+(?:gave|made|sent|offered|wrote|proposed|drafted|raised|shared|put forward|given|made)\\b`, 'iu'),
  // "would you change your advice": it was given. (A change that is yet to come, "what would make you change your advice", is taken out above.)
  new RegExp(`\\byou\\s+(?:change|revise|reconsider|defend|justify|stand by|stick with|keep|drop|withdraw)\\s+your\\s+(?:${MADE})\\b`, 'i'),
  new RegExp(`\\byour\\s+(?:${THING})\\b[^?,;.]{0,80}?\\s(?:change|differ|shift|be different)\\b`, 'i'),
  // "how has your view on the cap changed", "your position moved": a past form is a change of something given ("your point" alone is no reason)
  new RegExp(`\\byour\\s+(?:${THING}|view|position|point|stance)\\b[^?,;.]{0,80}?\\s(?:changed|shifted|moved|differed)\\b`, 'i'),
  new RegExp(`\\b(?:given|based on|in light of|following|after)\\s+your\\s+(?:(?:earlier|previous|first|last|original|initial)\\s+)?(?:${MADE})\\b`, 'i'),
  new RegExp(`\\byour\\s+(?:earlier|previous|first|last|original|initial)\\s+(?:${MADE})\\b`, 'i'),
];
/** Whether a question is about something the learner has not given yet but speaks of as given, or asks whether they did something. */
export const ABOUT_AN_ANSWER = {
  test(question: string): boolean {
    const read = [...WAITED_ON, SUPPOSED].reduce((q, re) => q.replace(re, ' '), question);
    return new RegExp(`\\byour\\s+(?:${THING})\\b`, 'i').test(read) || SAID_EARLIER.some((re) => re.test(read)) || /^\s*(did you|have you|do you think you)\b/i.test(question);
  },
};
/** The phrases by which a brief or ask tells the learner what to do: it should only describe. */
export const INSTRUCTING_PHRASES: readonly string[] = ['you need to', 'you must', 'you should', 'your task', 'your job'];
export const INSTRUCTS = new RegExp(`\\b(${INSTRUCTING_PHRASES.join('|')})\\b`, 'i');
/** The phrases in the plain words the model is told: "a, b or c". */
const INSTRUCTING_LIST = `${INSTRUCTING_PHRASES.slice(0, -1).join(', ')} or ${INSTRUCTING_PHRASES.at(-1)}`;
/**
 * The words by which a question opens with a premise: it states something before it asks, and what it
 * states is most often what only a fact holds. A question word straight after the opener makes it part of
 * the question itself ("With whom…", "Since when…"), not a premise. A hypothetical ("If…") is no premise.
 */
/**
 * What the device says of a question that opens with a premise, to the developer and to the model, when the point
 * prompt shows the card's own ways of asking (the stems block is in the system text, above the feedback).
 */
export const PREMISE_SAYS = 'opens with a premise; ask the question alone: begin with one of the ways an experienced counsel asks this, listed above, and state nothing before it';
/** The same, when the card has no stem the prompt shows: there is no list to point at. */
export const PREMISE_SAYS_PLAIN = 'opens with a premise; ask the question alone, in one short sentence';
/** What the device says to the model of one sentence with the question that tells what only a fact holds (the lead-in rule). */
export const LEAD_IN_TELLS_SAYS = 'a sentence beside the question holds something the ask and the brief do not say; leave that sentence out';
/** The same line's two halves: with the words that tell quoted, the quote stands between them (one instruction, the place named once). */
const LEAD_IN_TELLS_HEAD = 'a sentence beside the question holds something the ask and the brief do not say';
const LEAD_IN_TELLS_TAIL = 'leave that sentence out';
/** What the device says to the model of two or more sentences with the question (the lead-in rule). */
export const LEAD_IN_MANY_SAYS = 'more than one sentence stands with the question; keep at most one short sentence before it, holding nothing the ask and the brief do not say';
/** The developer's sentence of the lead-in rule (pointRules): what tells its finding from every other on the question. */
const LEAD_IN = /^points\.\d+\.question: holds (?:\d+ sentences|a sentence) besides the question/;
/** Whether a finding is the lead-in rule's (a lead-in that tells, or two or more sentences before the question). */
export const isLeadIn = (f: Finding): boolean => LEAD_IN.test(f.problem);
/** Whether a line is one of the two the device says of a premise. */
export const isPremiseSays = (says: string | null): boolean => says === PREMISE_SAYS || says === PREMISE_SAYS_PLAIN;
export const PREMISE_OPENERS: readonly string[] = ['given', 'considering', 'since', 'because', 'knowing', 'as', 'with', 'in light of', 'based on', 'now that', 'assuming', 'seeing that'];
/** Whether a text opens with a premise word, as the device reads a premise at the start of a question. */
export const opensWithPremise = (text: string): boolean => PREMISE.test(text);
const PREMISE = new RegExp(
  `^[\\s"“‘']*(?:${PREMISE_OPENERS.map((o) => o.replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}'’-])(?!\\s+(?:who|whom|whose|what|which|when|where|why|how)(?![\\p{L}\\p{N}'’-]))`,
  'iu',
);
/** The verbs by which an ask reports a message rather than being it, when a quotation mark follows. */
const NARRATES = /\b(messaged|wrote|writes|said|says|asks):\s*["“”‘’'«]/i;
/** Words that may stand before the colleague's role at the start of an ask that narrates. */
const ROLE_LEAD = new Set(['the', 'our', 'their', 'your', 'its', 'a', 'an']);
/**
 * Words that introduce a run of capitalized words as a role or a common noun, not a party: "their Lead
 * Security Architect", "our Platform Fees", "a Midwest Branch".
 */
const INTRODUCERS = new Set(['their', 'our', 'your', 'his', 'her', 'its', 'my', 'a', 'an']);
/** A reveal, notice or label that speaks about the mentor, when it is the mentor's own voice. */
const ABOUT_MENTOR = /\bthe\s+mentor\b/i;
/** The longest the session shows the ask line (`name (role) asks: text`) before cutting it. */
const ASK_LINE_MAX = 600;
/** The fewest words a label may have: a label is a complete phrase. */
export const LABEL_WORDS_MIN = 3;
/** The length of a run of words a question may not share with a fact that the ask and brief do not hold. */
export const FACT_RUN = 5;
/** The length of a run of words a question may not share with the mentor's later lines (the nudge, the smaller steps). */
export const MENTOR_RUN = 6;
/** The length of a run of words the ask or the brief may not share with the anchor's trigger line the prompt gave. */
export const ECHO_RUN = 6;
/** The longest the anchor's trigger line is given in the situation prompt: card text gets the same cut. */
export const ANCHOR_LINE_MAX = 300;

/**
 * The trigger line a situation was built on, and what kind of line it is: its mark's `kind` and `mixed` (null where the line
 * has no mark or the mark leaves that field out), and `chosenBy`: 'mark' when the marks narrowed the lines the hash chose
 * among, 'hash' when it chose among every line the brief's rules accept, as it did before lines were marked.
 */
export interface AnchorChoice { line: string; kind: TriggerKind | null; mixed: boolean | null; chosenBy: 'mark' | 'hash' }

/**
 * The anchor card's trigger line the situation prompt gives for this scenario id, with its mark. Among the card's
 * `when_to_use` lines that the brief's own rules accept on their face (`briefOnItsFace`), the best class the card has: (a)
 * marked observable and not mixed; else (b) marked diagnostic and not mixed; else (b′) marked not mixed, its kind not agreed
 * (a line both readers call one thing); else (c) every accepted line, marked or not.
 * Within it the line is picked from the id (the same id, the same line; other bits of the hash than the colleague's name),
 * and cut to 300 characters. A line the brief's rules refuse is never given: a model that echoed it would be refused for it.
 * `marks`: one per line of the anchor's card, in order; when left out, the content's own (`triggerMarks`), for the anchor
 * alone. With none, or a list that is not one per line, every line is class (c): the choice is the one made before marks.
 * Null when no line is left. Throws when the content lacks the anchor's card.
 */
export function anchorChoice(plan: GeneratePlan, content: Content, id: string, marks?: readonly (TriggerMark | null)[] | null): AnchorChoice | null {
  const card = content.habit(plan.anchor);
  // A look-alike that keeps its cast is the earlier situation written again with one fact turned: a line drawn afresh for its own id
  // would be an instruction to change that text. It is given none, so no use of the line (the prompt's sentence, the echo rule, the
  // runner's record) holds a line the writer never saw.
  if (castOf(plan, content) !== null) return null;
  const given = marks === undefined ? content.triggerMarks?.(plan.anchor) ?? null : marks;
  const usable = given !== null && given.length === card.when_to_use.length ? given : null;
  const lines = card.when_to_use
    .map((l, i) => ({ text: l.trim(), mark: usable?.[i] ?? null }))
    .filter((l) => l.text !== '' && briefOnItsFace(l.text, 'brief').length === 0);
  if (lines.length === 0) return null;
  const clean = (kind: TriggerKind | undefined) => lines.filter((l) => l.mark !== null && l.mark.kind === kind && l.mark.mixed === false);
  const pool = [clean('observable'), clean('diagnostic'), clean(undefined), lines].find((p) => p.length > 0)!;
  const chosen = pool[pickOtherFor(id, pool.length)];
  return { line: fit(chosen.text, ANCHOR_LINE_MAX), kind: chosen.mark?.kind ?? null, mixed: chosen.mark?.mixed ?? null, chosenBy: pool.length < lines.length ? 'mark' : 'hash' };
}

/** The line of anchorChoice alone: what the situation prompt gives, and what the echo rule holds the brief and the ask to. */
export function anchorLine(plan: GeneratePlan, content: Content, id: string, marks?: readonly (TriggerMark | null)[] | null): string | null {
  return anchorChoice(plan, content, id, marks)?.line ?? null;
}

/** The longest a "do less" statement's words are given in the situation prompt: the scenario schema's cap on them. */
export const STATEMENT_MAX = 240;

/**
 * The words of the plan's "do less" statement the situation is built on (its `when`), cut as card text is to 240 characters: what
 * the situation prompt gives, and what the echo rule holds the brief and the ask to. Null with no context or no such target. Read
 * by the target's statement id alone: no other statement's words are read. Throws when the content holds no words for it.
 */
export function statementWhen(plan: GeneratePlan, content: Content): string | null {
  if (plan.context === undefined) return null;
  const depth = lessTarget(plan)?.depth;
  if (depth === undefined) return null;
  const prose = content.depthProse?.(depth.statement) ?? null;
  if (prose === null) throw new Error(`the content holds no words for the statement "${depth.statement}"`);
  return fit(prose.when.trim(), STATEMENT_MAX);
}

/** What a brief or a message that repeats the call's words is told, in the form of the other lines the device tells a writer. */
const CALL_STATED_SAYS = 'states the call; show the situation and leave the call to the learner';

/** The longest "what is done instead" the stored point holds, and so the longest the prompts give. */
export const INSTEAD_SAYS_MAX = 80;

/** The longest the call is given in the situation's role (cut by `fit`, as the prompt cuts every statement text). */
export const CALL_MAX = 160;

/**
 * The call of the plan's "do less" statement, in the words the situation's role gives it (what is still done for a "lightly"
 * statement, what is done instead for every other kind), cut by `fit` to CALL_MAX, with whether nothing is asked of the
 * other side (`asksNothing`). A last full stop is dropped, so that the line that holds it ends with one. Null with no context
 * or no such target. Of `target` (default: the plan's first "do less" target; a plan with two reads each in turn). Read by the target's statement id alone. Throws when the content holds no words for it, as `statementWhen` does.
 */
export function statementCall(plan: GeneratePlan, content: Content, target: Target | null = lessTarget(plan)): { call: string; asksNothing: boolean } | null {
  if (plan.context === undefined) return null;
  const depth = target?.depth;
  if (depth === undefined) return null;
  const prose = statementProse(content, depth.statement);
  const words = depth.level === 'lightly' ? prose.does : prose.insteadSays;
  // A statement whose words hold no call is not told one; the point's step, which needs it, refuses the plan (`depthBlockOf`).
  if (typeof words !== 'string' || words.trim() === '') return null;
  const said = fit(words.trim(), CALL_MAX);
  // The same rule as the stored point's (`depthBlockOf`): the file's mark counts only on a concede that accepts.
  const marked = depth.keepsAnAsk === true && depth.level === 'concede' && prose.instead === 'accept';
  return { call: said.replace(/\.$/, ''), asksNothing: asksNothingOfTheOtherSide({ level: depth.level, instead: prose.instead, ...(marked ? { keepsAnAsk: true as const } : {}) }) };
}

/**
 * What the situation rules read of the plan beyond the anchor's line: the statement's words, whether a fact tells what decides it,
 * and the sentences of the context the prompt listed as shown.
 */
interface Decides {
  when: string | null; byFact: boolean; shown: string[];
  /** The call the situation's writer was told (`statementCall`): the brief and the message do not state it. Absent where none was told. */
  call?: string | null;
  /**
   * A look-alike that keeps its earlier scenario's cast: the names the reply must keep, and the earlier scenario's own texts that the
   * writer was given (its brief, message and facts' texts, and the facts' questions only where they were given: `gave`), which a reply
   * may repeat whatever the repeat rules say. Absent on every other plan.
   */
  cast?: { company: string; otherSide: string; texts: string[] } | null;
}
/**
 * `gave`: how the earlier text gave way to the writer's room (generate.ts `situationGave`), where the plan carries one. The facts'
 * questions are excused only where they were given, so only where `gave` says they were not dropped; with none given, never.
 */
const decidesOf = (plan: GeneratePlan, content: Content, gave: { questions: boolean } | null = null): Decides => {
  const cast = castOf(plan, content);
  return {
    when: statementWhen(plan, content),
    call: statementCall(plan, content)?.call ?? null,
    byFact: situationPath(plan) === 'fact',
    shown: shownDimensions(plan).map((d) => (CONTEXT_SAYS[d] as Record<string, string>)[plan.context![d]]),
    cast: cast === null ? null : {
      company: cast.company, otherSide: cast.otherSide,
      texts: [
        cast.earlier.brief, cast.earlier.ask.text, ...cast.earlier.facts.map((f) => f.text),
        ...(gave !== null && !gave.questions ? cast.earlier.suggestions.map((g) => g.text) : []),
      ],
    },
  };
};

/** The fewest content words (three letters or more, not on the card index's STOP_WORDS) a run must hold to tell part of the deciding fact. */
export const DECIDING_RUN_CONTENT_MIN = 2;
const contentWordsIn = (run: string) => run.split(' ').filter((k) => k.length >= 3 && !STOP_WORDS.has(k)).length;

/**
 * Whether `text` says what `told` says, by the one test the device has for it (the deciding fact's rule): a run of FACT_RUN words in
 * a row, holding DECIDING_RUN_CONTENT_MIN content words, that both hold. The first such run of `text`, or null. A run in `except` (the
 * five-word runs of a look-alike's earlier text) is not counted.
 */
export function toldIn(text: string, told: string, except: ReadonlySet<string> = new Set()): string | null {
  const runs = new Set([...runsOf(told, FACT_RUN)].filter((r) => contentWordsIn(r) >= DECIDING_RUN_CONTENT_MIN));
  return [...runsOf(text, FACT_RUN)].find((r) => runs.has(r) && !except.has(r)) ?? null;
}

/**
 * How many content words (the deciding fact's rule's: three letters or more, not on the card index's STOP_WORDS) a notice's text
 * shares with the sentence of the fact a look-alike turned, each word once and by the tokeniser's key. A count for a reader of a
 * run's record; nothing is refused on it.
 */
export function sharedContentWords(text: string, told: string): number {
  const held = contentKeys(told);
  return [...contentKeys(text)].filter((k) => held.has(k)).length;
}

/**
 * The content words of a text, each once, by the tokeniser's key (lower case, a trailing "'s" dropped, no stemming): three letters or
 * more and not on the card index's STOP_WORDS. The same test `contentWordsIn` applies to a run, which `toldIn` counts with.
 */
const contentKeys = (text: string): Set<string> => new Set(tokens(text).map((t) => t.key).filter((k) => k.length >= 3 && !STOP_WORDS.has(k)));

/**
 * Whether a text is the statement's own words alone: it holds at least one content word, and every content word it holds is a content
 * word of `statementWords` (`contentKeys`: case and a trailing "'s" do not matter; a plural or any other form is another word). A text
 * that adds one content word of its own is not. A test of copying, which the device can make exactly; it says nothing of whether the
 * circumstance is stated.
 */
export function ownWordsOnly(text: string, statementWords: string): boolean {
  const own = contentKeys(text);
  const held = contentKeys(statementWords);
  return own.size > 0 && [...own].every((k) => held.has(k));
}

/** What a named fact that is the statement's own words alone is told, as `situationFindings` says it. */
export const namedFactCopySays = (word: string) =>
  `the "${word}" fact repeats the general words of the call's reason; say that circumstance as it shows up in this deal, in this deal's terms`;
/**
 * Whether a "do less" point's question states the call (Task 53): the first run of FACT_RUN words in a row, holding at least
 * DECIDING_RUN_CONTENT_MIN content words, that the question and the call's own words (`toldIn`, the deciding fact's measure) both hold. Null when none.
 * Built and tested, and OFF: `lessRules` does not call it (see there).
 */
export const statesTheCall = (question: string, callWords: string): string | null => toldIn(question, callWords);
/**
 * The check on the texts a point shown BEFORE a "do less" point shows (its question, its notices' labels and texts, and its reveal) (Task 60,
 * built off; ON since Task 59, by the design session's ruling). `generateScenario` runs it unless its option `beforeShownChecks` is false, and
 * its default is this constant. Such a point is told nothing of the "do less" point, so this refuses a text that speaks of it anyway: the
 * phrases that say another point exists or will deal with something (`ANOTHER_POINT_PHRASES`, a closed list, and "leaving aside" or "setting
 * aside" followed within `ASIDE_WORDS` words by a content word of the "do less" habit's name or of its statement). A point shown after the
 * "do less" point, the "do less" point itself, and a plan with no "do less" point are not checked by it. (Its companion, a run of words shared
 * with the call's own words, refused nothing in 4,116 texts and is gone.)
 */
export const BEFORE_SHOWN_CHECKS_ON = true;
/** How many words after "leaving aside" or "setting aside" a word of the habit's name or of its statement may stand for the phrase to name the "do less" point's matter. */
export const ASIDE_WORDS = 8;
/** The phrases of (a) that are refused whatever follows them: a text that says another point exists or will deal with something. */
export const ANOTHER_POINT_PHRASES = ['another point', 'the other point', 'another conversation', 'a later point', 'elsewhere in this session'] as const;
/**
 * "another point", "the other point" and "a later point" count where the clause or the sentence goes on in any other way, and where "of" or "in"
 * is followed, within two words, by "session", "conversation", "exercise", "scenario" or "discussion" ("of this session", "in the conversation");
 * not when the next word is of, in, at, on, where or when and nothing of that kind follows (the idioms: "another point of view", "the other point
 * of contact", "at another point in the term", "a later point in the negotiation", "another point on which"). The other two phrases are unconditional.
 */
const ANOTHER_POINT_PHRASE = new RegExp(
  `\\b((?:another point|the other point|a later point)(?:(?!\\s+(?:of|in|at|on|where|when)\\b)|(?=\\s+(?:of|in)\\s+(?:[\\p{L}'’-]+\\s+){0,2}?(?:session|conversation|exercise|scenario|discussion)\\b))|another conversation|elsewhere in this session)\\b`,
  'iu',
);
/** What the model is told of a text that says another point exists, quoting the phrase it found (a line sent to a model only). */
export const saysAnotherPoint = (phrase: string) =>
  `says that another point exists ("${phrase}"): each point stands by itself, and nothing in it speaks of another point of this session`;

/** The phrase of (a) that `text` holds, as written, or null. `habit` is the "do less" habit's name, `matterWords` the words of its statement (and its call). */
export function sayingAnotherPoint(text: string, habit: string, matterWords: string): string | null {
  const plain = ANOTHER_POINT_PHRASE.exec(text);
  if (plain !== null) return plain[0];
  const matter = contentKeys(`${habit}\n${matterWords}`);
  for (const m of text.matchAll(/\b(?:leaving|setting) aside\b/gi)) {
    const after = tokens(text.slice(m.index! + m[0].length)).slice(0, ASIDE_WORDS);
    if (after.some((t) => matter.has(t.key))) return m[0];
  }
  return null;
}

/**
 * The shown texts of a point at plan index `at`, each with its path: the question, each notice's label and text, and the reveal.
 */
export function shownTexts(point: WrittenPoint, at: number): [string, string][] {
  return [
    [`points.${at}.question`, point.question],
    ...[point.key, point.second, ...(point.third ? [point.third] : [])].flatMap((n, j): [string, string][] => [[`points.${at}.notices.${j}.label`, n.label], [`points.${at}.notices.${j}.text`, n.text]]),
    [`points.${at}.reveal`, point.reveal],
  ];
}

/**
 * The findings of the phrase check on a point at plan index `at`, for each "do less" point it is shown before: `habit` its name, `call` its call's
 * words whole, `when` the statement's circumstance (the words the check matches after "leaving aside"). See `BEFORE_SHOWN_CHECKS_ON`.
 */
export function beforeShownFindings(point: WrittenPoint, at: number, told: readonly { habit: string; call: string; when?: string }[]): Finding[] {
  const out: Finding[] = [];
  for (const [path, value] of shownTexts(point, at)) {
    for (const t of told) {
      const phrase = sayingAnotherPoint(value, t.habit, `${t.when ?? ''}\n${t.call}`);
      if (phrase !== null) out.push(found(path, 'says another point exists', saysAnotherPoint(phrase)));
    }
  }
  return once(out);
}
/** What the model is told of a "do less" point's question that states the call: quoting nothing of the reply. */
export const LESS_STATES_SAYS = 'states the call; ask what the learner would do about this habit here, and leave the call to the learner';
/** What a key notice that is the statement's own words alone is told. */
export const KEY_NOTICE_COPY_SAYS = "the first notice repeats the statement's own words; say the call as a sentence about this situation";

/**
 * Ordinary capitalized words of a deal that a point may use though the situation does not: they
 * name a kind of thing, not a particular person, team, company, product or date.
 */
export const ORDINARY_CAPITALS: readonly string[] = ['Agreement', 'Contract', 'Counsel', 'Company', 'Customer', 'Vendor', 'Supplier', 'Legal', 'Product'];
/**
 * Regimes, standards, certifications and trade acronyms that an ask may mention though the brief does not: they are
 * not a party. Only the words the name rule would otherwise take for a name are listed (the rest of the closed list,
 * all capitals or three letters, it already lets through; "IoT" only with a digit group, as "IoT2"). A word is compared without case, and without a trailing
 * digit group ("SOC 2", "SOC2"); a hyphenated run of them ("PCI-DSS") is exempt. The exemption is for the standalone
 * word: beside another capitalized word that is not itself one of these ("Star Freight") it is part of a name.
 */
export const STANDARDS_NOT_PARTIES: readonly string[] = ['FedRAMP', 'StateRAMP', 'SLAs', 'APIs', 'SaaS', 'IoT', 'STAR'];
/** The words that give a standard its level or its type: part of the standard, never a name, beside one. */
const STANDARD_TAILS: ReadonlySet<string> = new Set(['high', 'moderate', 'low', 'authorized', 'ready', 'type', 'level', 'tier', 'i', 'ii', 'iii', '1', '2', '3']);
/**
 * Capitalized words an ask may use though the brief does not, for the rule on a name only the ask uses (no other
 * rule reads it): the words of a role or a department, of a document of a deal, and of a country's own name. A
 * place on the on-device finder's lists (`isPlaceName`, identify.ts) is exempt too, and so is a single capital letter ("Exhibit A").
 */
export const ORDINARY_IN_AN_ASK: readonly string[] = [
  'Engineering', 'Board', 'Sales', 'Finance', 'Legal', 'Procurement', 'Security', 'Marketing', 'Operations', 'Compliance', 'Privacy', 'Support',
  'Lead', 'Architect', 'Officer', 'Manager', 'Director', 'Head', 'Chief', 'General', 'Counsel', 'President', 'Vice', 'Senior', 'Principal',
  'Executive', 'Team', 'Committee', 'Department',
  'Master', 'Services', 'Agreement', 'Statement', 'Work', 'Order', 'Form', 'Exhibit', 'Schedule', 'Addendum', 'Amendment', 'Annex', 'Appendix',
  'Proof', 'Concept', 'Pilot', 'Terms', 'Conditions', 'Policy', 'Data', 'Processing', 'License', 'Subscription', 'Renewal', 'Term', 'Sheet',
  'Letter', 'Intent', 'Memorandum', 'Understanding', 'Notice',
  'United', 'States', 'Kingdom', 'European', 'Union', 'Europe',
];
const standardKey = (word: string) => word.toLowerCase().replace(/\d+$/, '');
const isStandard = (word: string) => {
  const parts = word.split('-').map(standardKey).filter((x) => x !== '');
  const held = STANDARDS_NOT_PARTIES.map((w) => w.toLowerCase());
  return parts.length > 0 && parts.every((x) => held.includes(x));
};
/** Words the point prompt itself gives the model, beyond the card: the scenarios lean on United States practice. */
const PROMPT_WORDS: readonly string[] = ['United', 'States'];
/** Weekdays and months. "may" is not one: it is far more often the verb. Shared with the own reading's checks. */
export const DATE_WORDS: ReadonlySet<string> = new Set([
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
]);
/** A weekday or month as the code's own list has it, capitalized: the model may be told it, since it is not the reply's text. */
const dateName = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

/** The loader's sentence for one scenario, led by the path it names. */
function checkProblem(id: string, problem: string): string {
  const rest = problem.startsWith(`scenario ${id}: `) ? problem.slice(`scenario ${id}: `.length) : problem;
  const point = /^point (\d+)(:\s*)?/.exec(rest);
  if (point) return `points.${point[1]}: ${point[2] ? rest.slice(point[0].length) : rest}`;
  for (const [lead, path] of [['topic ', 'topics'], ['suggestion ', 'suggestions'], ['sample', 'sample']] as const) {
    if (rest.startsWith(lead)) return `${path}: ${rest}`;
  }
  return `(scenario): ${rest}`;
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const LONGEST_ANSWER = 'x'.repeat(MAX_ANSWER_CHARS);

/** Runs a prompt builder at its largest; a BudgetError or a failure to build is a problem, and not one the model can act on. */
function tryPrompt(out: Finding[], path: string, what: string, build: () => unknown): void {
  try {
    build();
  } catch (e) {
    out.push(found(path, e instanceof BudgetError ? `the ${what} prompt does not fit: ${e.message}` : `the ${what} prompt could not be built: ${why(e)}`, null));
  }
}

/** The error a prompt builder throws at its largest, or null where it builds. */
function thrownBy(build: () => unknown): unknown {
  try {
    build();
    return null;
  } catch (e) {
    return e;
  }
}

/** The assembler's words for the point part over its room (budget.ts `assemble`). */
const POINT_PART_OVER = /^The point part is (\d+) characters; its cap is (\d+)\.$/;
/** The least a text may be asked down to: below this the text could not still say anything, and the model is told nothing of it. */
const LEAST_TARGET = 40;

/**
 * What to shorten when the point part of the reading prompt is over its room by `over` characters. The texts of the point that stand in that part
 * word for word are its question and its notices' texts (readPointSlot: `Question put to the learner: ${question}`, and each notice by its text);
 * the labels, the reveal and the card's own lines are not in it, and a card's text is cut by the prompt itself, so shortening it saves nothing. The
 * longest of those is named (never the device's own question, which no model can change), with its length and a target: its length less the overflow and
 * a margin of a sixth of the overflow, at least 20 characters, rounded down to a ten, so that cutting it there makes the part fit. Null where that target is
 * under LEAST_TARGET: no cut of one text mends the part, and the model is told nothing, as before.
 */
export function shortenReading(p: Point, at: string, over: number): { field: string; says: string } | null {
  const texts: { field: string; text: string }[] = [
    ...(p.question === CONTRAST_QUESTION ? [] : [{ field: `${at}.question`, text: p.question }]),
    ...p.notices.map((n, j) => ({ field: `${at}.notices.${j}.text`, text: n.text })),
  ];
  const longest = texts.reduce<{ field: string; text: string } | null>((a, b) => (a === null || b.text.length > a.text.length ? b : a), null);
  if (longest === null) return null;
  const target = Math.floor((longest.text.length - over - Math.max(20, Math.ceil(over / 6))) / 10) * 10;
  if (target < LEAST_TARGET) return null;
  return { field: longest.field, says: `this was ${longest.text.length} characters; write it in at most ${target} characters (about ${wordsFor(target)} words), so that the whole point fits the mentor's prompt.` };
}


/** Every word of a text, bare and lower-cased. */
function wordsOf(text: string): Set<string> {
  return new Set(tokens(text).map((t) => t.key));
}

/**
 * The words of a text that are capitalized and not the first word of their sentence, longer than
 * three letters; with `dates`, a capitalized weekday or month name too, wherever it stands. Each is
 * given as written (bare) and lower-cased.
 */
function namedWords(text: string, dates = false): { word: string; key: string }[] {
  return tokens(text).filter((t) => isNamed(t, dates)).map(({ word, key }) => ({ word, key }));
}

/** The word rule of namedWords for one word. */
const isNamed = (t: Token, dates: boolean) => t.word.length > 3 && capitalized(t) && (!t.first || (dates && DATE_WORDS.has(t.key)));

/**
 * The places of the words that belong to a run of capitalized words introduced by a possessive or an
 * indefinite article ("their Lead Security Architect", "our Platform Fees"): a role or a common noun,
 * not a party. A run is broken by anything but white space.
 */
function introducedRuns(toks: Token[]): Set<number> {
  const out = new Set<number>();
  const joined = (t: Token) => /^\s+$/.test(t.gap);
  for (let i = 1; i < toks.length; i++) {
    if (!INTRODUCERS.has(toks[i - 1].key) || !joined(toks[i]) || !capitalized(toks[i])) continue;
    for (let j = i; j < toks.length && capitalized(toks[j]) && (j === i || joined(toks[j])); j++) out.add(j);
  }
  return out;
}

/**
 * The continents and regions the finder's lists (identify.ts) lack, lower-cased. Read only by the rule on a name the
 * situation does not hold: a place is not an unknown name, whichever form of it the situation holds. They are kept
 * out of the finder's lists on purpose: there, a region would change from suggested to unsuggested in a learner's text.
 */
export const REGION_NAMES: ReadonlySet<string> = new Set([
  'asia', 'southeast asia', 'south asia', 'east asia', 'central asia', 'west asia', 'asia pacific', 'asia-pacific', 'asia pacific region',
  'africa', 'north africa', 'west africa', 'east africa', 'southern africa', 'sub-saharan africa',
  'europe', 'western europe', 'eastern europe', 'central europe', 'northern europe', 'southern europe',
  'north america', 'south america', 'central america', 'latin america', 'americas', 'the americas', 'caribbean', 'middle east',
  'oceania', 'antarctica', 'scandinavia',
  // Regions of one country, kept to a few by design: this list was already closed (the world's regions), and a region of a country is
  // geography, not an ordinary word. It is not extended by what a corpus wrote.
  'east coast', 'west coast', 'gulf coast', 'midwest', 'new england', 'pacific northwest',
]);

/** The places of the tokens that stand in a place or nationality of the on-device finder's lists (identify.ts), of one to four words joined by white space; with `regions`, a continent or region of REGION_NAMES too. */
function placesIn(toks: Token[], regions = false): Set<number> {
  const joined = (t: Token) => /^\s+$/.test(t.gap);
  const out = new Set<number>();
  for (let i = 0; i < toks.length; i++) {
    for (let n = 1; n <= 4 && i + n <= toks.length; n++) {
      const run = toks.slice(i, i + n);
      if (run.slice(1).some((t) => !joined(t))) break;
      const text = run.map((t) => t.word).join(' ');
      if (isPlaceName(text) || (regions && REGION_NAMES.has(text.toLowerCase()))) run.forEach((_, k) => out.add(i + k));
    }
  }
  return out;
}

// ---- Holding a word: the form a word takes, not a list of words --------------------------------------------------------------
// The two rules that refuse a name the situation does not hold ("relies on" for a point, "names" for an ask) compare a word with
// the words the situation holds by their parts and forms, never by a list of this corpus's words.

/** A gap that ends in an opening quotation mark: the word after it opens a quotation, and is capitalized for that. */
const OPENS_QUOTE = /(^|[\s(\[—–:])["“‘]\s*$/u;
/**
 * Whether a word is the first of a quoted passage that is a sentence: it follows an opening quotation mark and the passage, to its
 * closing mark, is three words or more. The word is then capitalized as the first word of any sentence is. A quotation of one or two
 * words is a term or a name, and its words are checked like any other (a sentence's first word is `first`).
 */
export function opensQuotation(t: Token, text: string): boolean {
  if (!OPENS_QUOTE.test(t.gap)) return false;
  // The mark just before the word, and the mark that closes it: the marks of the text are paired in order (an opening mark begins a
  // passage, a closing mark ends the last one begun), so a mark that is never closed quotes nothing, whatever mark comes after it.
  const gapAt = t.at - t.gap.length;
  const mark = gapAt + t.gap.search(/["“‘]\s*$/u);
  const close = closingMarkOf(text, mark);
  return close !== null && tokens(text.slice(t.at, close)).length >= 3;
}
/** The place of the mark that closes the quotation opened by the mark at `open`, or null where it is never closed. */
function closingMarkOf(text: string, open: number): number | null {
  const stack: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const before = i === 0 ? ' ' : text[i - 1];
    const after = text[i + 1] ?? ' ';
    // A straight mark opens where it follows a space (or an opening bracket, a colon or a dash) and a letter or digit follows it; any other straight mark closes.
    const opens = c === '“' || c === '‘' || (c === '"' && (/[\s(\[—–:]/.test(before) || i === 0) && /[\p{L}\p{N}]/u.test(after));
    const closes = c === '”' || (c === '"' && !opens) || (c === '’' && !/[\p{L}\p{N}]/u.test(after) && stack.length > 0);
    if (opens) stack.push(i);
    else if (closes) {
      const begun = stack.pop();
      if (begun === open) return i;
    }
  }
  return null;
}
/** The pronouns that take "'ll" and "'d" as a contraction ("they'll", "she'd"). */
const PRONOUNS: ReadonlySet<string> = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they', 'that', 'there', 'here', 'what', 'who']);
/**
 * A contraction ("We're", "I've", "don't"): a word that ends in one of the closed contraction endings, never a name. "'ll" and "'d"
 * count only after a pronoun, or after a word the situation holds as an ordinary lower-case word ("the team'll"): a capitalized unknown
 * word with "'ll" ("Quillmoor'll") is checked as a name. Any other word with an apostrophe inside it ("O'Neill", "D'Angelo") is
 * checked as a name too. (A final "'s" never reaches here: the word is cut of it first.)
 */
export function isContraction(word: string, hold?: Hold): boolean {
  const w = word.toLowerCase().replace(/’/g, "'");
  if (/\p{L}(?:n't|'re|'ve|'m)$/u.test(w)) return true;
  const modal = /^(\p{L}+)'(?:ll|d)$/u.exec(w);
  return modal !== null && (PRONOUNS.has(modal[1]) || (hold?.lower.has(modal[1]) ?? false));
}
/** An acronym, or its plural ("API", "KPIs"): letters and digits, all capitals, two or more. Never a name. */
const isAcronym = (w: string) => /^[\p{Lu}\d]{2,}$/u.test(w) || /^[\p{Lu}\d]{2,}s$/u.test(w);
/**
 * What makes the demonym or adjective of a place, exactly: one of these four endings, then optionally "s" (the plural), on the name
 * of a place the situation holds and the finder knows, either as it stands or with its final vowel dropped: Estonia and "n"
 * (Estonian), Hawaii and "an" (Hawaiian), Italy and "ian" (ital + ian), China and "ese" (chin + ese), Malta and "ese" (Maltese).
 * Nothing else. The endings are not paired with the form of the place they belong with (that is not a few lines of form), so this
 * passes some non-words ("Chinan", "Chinian", "Panamian") and refuses some real demonyms ("Germanic", "German", "Panamanian",
 * "Iraqi", "Greek", "Welsh"), as the report says.
 */
const PLACE_ENDINGS: readonly string[] = ['n', 'an', 'ian', 'ese'];
const CONNECTIVES: ReadonlySet<string> = new Set(['of', 'and', 'the', 'for', 'to', 'a', 'an', 'in', 'on', 'or']);

/** What a situation holds, for the comparison: its words, its ordinary words, the initials of its runs of words, its names. */
export interface Hold {
  /** Every word, and every part of a hyphenated word, lower-cased; single letters joined by full stops ("U.S.") as one word. */
  held: Set<string>;
  /** Words written in lower case somewhere in the texts the situation holds (never in the text being checked): ordinary words, whatever their case here. */
  lower: Set<string>;
  /**
   * The lower-cased initials, of three letters or more, of every run of words that stand together, where each word that is no
   * "of", "and", "the" and the like is capitalized in the situation (with and without those little words). A run of ordinary words has none.
   */
  initials: Set<string>;
}

/** The parts of a hyphenated word that hold letters. */
const partsOf = (w: string) => (w.includes('-') ? w.split('-').filter((p) => /\p{L}/u.test(p)) : [w]);

/**
 * What the texts of a situation hold. A word is an ordinary word (`lower`) only by what the OTHER texts of the situation say of it: the
 * brief and the facts hold it in lower case. The text being checked (a point's, an ask) never vouches for its own words, so the point
 * check and the ask check take their evidence the same way.
 */
export function holdOf(texts: readonly string[]): Hold {
  const held = new Set<string>();
  const lower = new Set<string>();
  const initials = new Set<string>();
  const together = (t: Token) => /^[\s/-]+$/.test(t.gap);
  for (const text of texts) {
    const toks = tokens(text);
    toks.forEach((t, i) => {
      held.add(t.key);
      for (const p of partsOf(t.key)) held.add(p);
      // "U.S.": single letters joined by full stops are one word.
      let run = '';
      for (let j = i; j < toks.length && toks[j].word.length === 1 && (j === i || /^\.$/.test(toks[j].gap)); j++) run += toks[j].key;
      if (run.length >= 2) held.add(run);
      // The initials of the words that stand together.
      let all = '';
      let some = '';
      for (let j = i; j < Math.min(toks.length, i + 6); j++) {
        if (j > i && !together(toks[j])) break;
        // Every word that is not a little word must be capitalized: the abbreviation of a run of ordinary words is no abbreviation.
        if (!CONNECTIVES.has(toks[j].key) && !capitalized(toks[j])) break;
        const letter = toks[j].key[0];
        all += letter;
        if (!CONNECTIVES.has(toks[j].key)) some += letter;
        if (j > i && !CONNECTIVES.has(t.key) && !CONNECTIVES.has(toks[j].key)) {
          if (all.length >= 3) initials.add(all);
          if (some.length >= 3) initials.add(some);
        }
      }
    });
  }
  for (const text of texts) {
    for (const t of tokens(text)) if (!capitalized(t)) for (const p of partsOf(t.key)) lower.add(p);
  }
  return { held, lower, initials };
}

/** A word is a held word: itself or its plural (the check always had that, `sameWord`), or the held word inflected by "ed" or "ing" (`sameForm`). */
const formsHeld = (key: string, set: ReadonlySet<string>): boolean => {
  if (set.has(key) || sameWord(key, set)) return true;
  // The held words it could be an inflection of: take the ending off, in each way a word takes it on.
  const bases: string[] = [];
  if (key.endsWith('ing')) bases.push(key.slice(0, -3), `${key.slice(0, -3)}e`, key.slice(0, -4));
  if (key.endsWith('ed')) bases.push(key.slice(0, -2), key.slice(0, -1), key.slice(0, -3), `${key.slice(0, -3)}y`);
  return bases.some((b) => b.length >= 3 && set.has(b) && sameForm(key, b));
};

/** One word of one part, held: as the word or its inflection, a demonym of a place held, an ordinary word, or the initials of capitalized words that stand together. */
function plainHeld(word: string, hold: Hold): boolean {
  const key = word.toLowerCase();
  if (formsHeld(key, hold.held)) return true;
  // The demonym or adjective of a place the situation holds ("Estonian", "Estonians", "Italian", "Chinese"): the place and one of the
  // four endings (`PLACE_ENDINGS`), singular or plural. Only a place: a name made by adding a letter or a syllable to a person's or a
  // company's ("Maria", "Marian") is another name.
  for (const ending of PLACE_ENDINGS) {
    for (const plural of ['', 's']) {
      const tail = `${ending}${plural}`;
      if (!key.endsWith(tail) || key.length - tail.length < 3) continue;
      const stem = key.slice(0, -tail.length);
      // "Estonian" from "Estonia", "Italian" from "Italy", "Chinese" from "China", "Maltese" from "Malta": the place's final vowel may give way.
      for (const base of [stem, ...[...'aeiouy'].map((v) => `${stem}${v}`)]) {
        if (base.length >= 4 && hold.held.has(base) && (REGION_NAMES.has(base) || isPlaceName(`${base[0].toUpperCase()}${base.slice(1)}`))) return true;
      }
    }
  }
  if (isAcronym(word)) return true;
  if (formsHeld(key, hold.lower)) return true;
  // The plural of an abbreviation ("SLAs") is its capitals and a lower-case "s".
  return hold.initials.has(key) || (/^\p{Lu}{2,}s$/u.test(word) && hold.initials.has(key.slice(0, -1)));
}

/**
 * Whether the situation holds a word: it is a contraction; or, taken apart at its hyphens, each part that is a name (has a capital and
 * two letters or more) is held in the form `plainHeld` knows. A word with no hyphen is its own one part.
 */
export function holdsWord(word: string, hold: Hold): boolean {
  if (isContraction(word, hold)) return true;
  if (!word.includes('-')) return plainHeld(word, hold);
  return partsOf(word).every((p) => p.length < 2 || !/\p{Lu}/u.test(p) || plainHeld(p, hold));
}

/**
 * The words of one text of a point that the "relies on" rule refuses: capitalized where they do not open a sentence or a quotation
 * (a date, wherever it stands), not all capitals, not a word the prompt itself showed (`shown`), not held by the situation
 * (`holdsWord`), not a place, and not a word of a Title Case label. Each once, as written, with its lower-cased key.
 */
export function namesNotHeld(path: string, value: string, hold: Hold, shown: ReadonlySet<string>): { word: string; key: string }[] {
  // A place or a nationality ("an American subsidiary") is no person, team, company or product: exempt, as in the stray-name rule.
  // The places are found only when a word is missing: isPlaceName is slow, and most texts have none.
  const toks = tokens(value);
  // A word that opens a quotation is capitalized for that, as one that opens a sentence is: no name, unless it is a date.
  const candidates = toks.flatMap((t, j) => (isNamed(t, true) && !(opensQuotation(t, value) && !DATE_WORDS.has(t.key)) && t.word !== t.word.toUpperCase() && !shown.has(t.key) && !holdsWord(t.word, hold) ? [j] : []));
  const inPlace = candidates.length > 0 ? placesIn(toks, true) : new Set<number>();
  // A notice's label in Title Case names no one: only a date in it is still read. The notice's text, the question and the reveal are read whole.
  const headed = /\.notices\.\d+\.label$/.test(path) && titleCased(value);
  const missing = candidates.filter((j) => !inPlace.has(j) && !(headed && !DATE_WORDS.has(toks[j].key))).map((j) => ({ word: toks[j].word, key: toks[j].key }));
  return [...new Map(missing.map((w) => [w.word, w])).values()];
}

/** What the stray-name rule holds of a situation: the colleague, the brief and the facts, and no word of the ask itself. */
export function strayHold(askOf: { name: string; role: string }, brief: string, facts: readonly { text: string; why: string }[]): Hold {
  return holdOf([askOf.name, askOf.role, brief, ...facts.flatMap((f) => [f.text, f.why])]);
}

/**
 * Whether a notice label is written in Title Case: at least two words over three letters, every such word capitalized.
 * Such a label is a heading of what the learner did, not a place where a point names anyone.
 */
export function titleCased(text: string): boolean {
  const long = tokens(text).filter((t) => t.word.length > 3);
  return long.length >= 2 && long.every(capitalized);
}

/** Every run of `n` consecutive words of a text, lower-cased, each joined by one space. */
function runsOf(text: string, n: number): Set<string> {
  const keys = tokens(text).map((t) => t.key);
  const out = new Set<string>();
  for (let i = 0; i + n <= keys.length; i++) out.add(keys.slice(i, i + n).join(' '));
  return out;
}


/**
 * The distinctive words of a fact, lower-cased: its names under the word rule of "relies on" (capitalized,
 * not first in its sentence, over three letters, not an acronym, not an ordinary contract word) and its
 * capitalized month and weekday names, wherever they stand.
 */
function distinctiveWords(text: string): string[] {
  const stop = new Set(ORDINARY_CAPITALS.map((w) => w.toLowerCase()));
  return namedWords(text, true).filter(({ word, key }) => word !== word.toUpperCase() && !stop.has(key)).map((w) => w.key);
}

/** The most characters the quoted words of a told line may hold, all of them together, with their quotation marks. */
export const QUOTE_MAX = 80;
/** What a told line ends with after the words a question gave away. */
const LEAVE_OUT = 'leave those words out';
const ASK_FOR_IT = 'the learner has to ask for it';
/** The most a feedback line may hold (FEEDBACK_LINE_MAX of generate.ts, which the line is cut to; a test holds the two equal). */
export const TOLD_LINE_MAX = 200;
/** What leads a told line about a question: "- the question: ". */
const QUESTION_LEAD = '- the question: '.length;
/**
 * What a quote may hold in a told line that is `fixed` characters without it: QUOTE_MAX, and less where the line would then pass
 * the most a feedback line holds (the lead-in rule's line is long), so the instruction that ends the line is never cut off.
 */
const quoteRoom = (fixed: number): number => Math.min(QUOTE_MAX, TOLD_LINE_MAX - QUESTION_LEAD - fixed);

/**
 * A double quotation mark, straight or curly, inside quoted words is written as a single straight one. This is the one way the quoted
 * words may differ from the question as written: they stand inside the told line's own double quotation marks, where one of the
 * question's would end the quote early and nest. The length is the same.
 */
const singleQuotes = (words: string): string => words.replace(/["“”„]/g, "'");

/**
 * The run of `n` words of a question that `run` names (lower-cased, single spaces, as `runsOf` keeps it), as the question wrote it:
 * its own case and spacing, never a fact's. Cut at a word, no ellipsis, so that it and its quotation marks are at most `room`
 * characters. Null where the question holds no such run or no word of it fits.
 */
function runAsWritten(question: string, run: string, room: number): string | null {
  const toks = tokens(question);
  const keys = run.split(' ');
  for (let i = 0; i + keys.length <= toks.length; i++) {
    if (!keys.every((k, j) => toks[i + j].key === k)) continue;
    const start = question.indexOf(toks[i].word, toks[i].at);
    let best: string | null = null;
    for (let j = 0; j < keys.length; j++) {
      const last = toks[i + j];
      const piece = question.slice(start, question.indexOf(last.word, last.at) + last.word.length);
      // Where even the first word does not fit, `best` stays null: the line is given without a quote, on purpose, since a cut inside a word is worse.
      if (piece.length + 2 > room) break;
      best = singleQuotes(piece);
    }
    return best;
  }
  return null;
}

/**
 * The words of `keys` (lower-cased words and figures, as the checks hold them) as the question wrote them, each once, in order;
 * only those that stand in the question. Whole words only, and all of them together within `room` as quoted (`"a", "b"`).
 */
function wordsAsWritten(question: string, keys: readonly string[], room: number): string[] {
  const toks = tokens(question);
  const figures = [...question.matchAll(FIGURE_TOKEN)].map((m) => {
    const raw = m[0].replace(/[.,'’-]+$/u, '');
    return { raw, key: raw.replace(/[$,]/g, '').replace(/^(\d+)(?:st|nd|rd|th)$/i, '$1').toLowerCase() };
  });
  const out: string[] = [];
  let size = 0;
  for (const k of keys) {
    const w = toks.find((t) => t.key === k)?.word ?? figures.find((f) => f.key === k && /^\$?\d/.test(f.raw))?.raw;
    if (w === undefined || out.includes(w)) continue;
    const next = size + (out.length > 0 ? 4 : 0) + w.length + 2;
    if (next > room) break;
    out.push(singleQuotes(w));
    size = next;
  }
  return out;
}

/** A told line's ending for the words a question gave away: ` ("a", "b")`, or nothing where none stands in the question. */
const quoted = (words: readonly string[]): string => (words.length === 0 ? '' : ` ("${words.join('", "')}")`);

/** What the device tells the model of a real company's name: in the prompt's own terms, never that a name is "invented". */
export const REAL_COMPANY_SAYS = "names a real company; make up every company's name";

/**
 * The rules every string the model wrote is held to: no real company; no "wrong" or "incorrect" where the learner reads it; no letter
 * from another script (`otherScriptProblem`; a written scenario has no learner input, so none is allowed).
 */
function stringRules(strings: Located[]): Finding[] {
  const out: Finding[] = [];
  for (const [path, value] of strings) {
    const script = otherScriptProblem(value);
    if (script !== null) out.push(found(path, script, script));
    const name = realNameIn(value);
    if (name) out.push(found(path, `names a real company ("${name}"); every company must be invented`, REAL_COMPANY_SAYS));
    if (LEARNER_READ.test(path) && BANNED.test(value)) {
      out.push(found(path, 'uses "wrong" or "incorrect", which the mentor never says', 'uses a word the mentor never says: wrong or incorrect'));
    }
  }
  return out;
}

/**
 * The rules that look only at a question's own words: exactly one question mark, not about an
 * answer the learner has not given, neither "wrong" nor "incorrect". A point's question is held to
 * them, and a card's stem that breaks one is not shown to the model (`shownStems`).
 */
export function questionOnItsFace(question: string, path: string, premiseSays: string = PREMISE_SAYS_PLAIN): Finding[] {
  const out: Finding[] = [];
  const marks = (question.match(/\?/g) ?? []).length;
  if (marks !== 1) {
    const says = `holds ${marks} question marks; a mentor's question is exactly one question`;
    out.push(found(path, says, says));
  }
  if (ABOUT_AN_ANSWER.test(question)) {
    const says = "is about an answer the learner has not given; a mentor's question asks them to think about the situation";
    out.push(found(path, says, says));
  }
  if (BANNED.test(question)) out.push(found(path, 'uses "wrong" or "incorrect", which the mentor never says', 'uses a word the mentor never says: wrong or incorrect'));
  if (PREMISE.test(question)) out.push(found(path, premiseSays, premiseSays));
  return out;
}

/**
 * The rules that look only at a brief's or an ask's own words: it never tells the reader what to do, and
 * never says "wrong" or "incorrect". The brief and the ask are held to them, and a card's trigger line
 * that breaks one is not given to the model (`anchorLine`).
 */
export function briefOnItsFace(value: string, path: string): Finding[] {
  const out: Finding[] = [];
  const told = INSTRUCTS.exec(value);
  if (told) {
    out.push(found(
      path,
      `tells the reader what to do ("${told[0]}"); it says only who they are, what the company does and what has happened`,
      `tells the reader what to do; it never says ${INSTRUCTING_LIST}, and says only who they are, what the company does and what has happened`,
    ));
  }
  if (BANNED.test(value)) out.push(found(path, 'uses "wrong" or "incorrect", which the mentor never says', 'uses a word the mentor never says: wrong or incorrect'));
  return out;
}

/** The stems of a card the point prompt shows: those the question rules accept on their face, eight at most. */
export function shownStems(card: HabitCard): string[] {
  return promptStems(card, (stem) => questionOnItsFace(stem, 'stem').length === 0);
}

/** The words a question opens with once its premise is gone: a question word or an auxiliary. */
const QUESTION_WORDS = ['who', 'whom', 'whose', 'what', 'which', 'when', 'where', 'why', 'how'];
const QUESTION_OPENERS = [
  ...QUESTION_WORDS,
  'is', 'are', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'has', 'have', 'might', 'may', 'must',
];
/**
 * A text that opens as a question does: with a question word or an auxiliary, after "And", "But", "So" or "Or" if one
 * comes first ("And would Sec. 2 still apply?"). Read by the splitter only (`sentencesOf`).
 */
const QUESTION_OPENING = new RegExp(`^\\s*["“'‘(]?(?:(?:and|but|so|or)\\s+)?(?:${QUESTION_OPENERS.join('|')})(?![\\p{L}\\p{N}'’-])`, 'iu');
const BEFORE_THE_QUESTION = new RegExp(`^[^]*?,\\s*(?=(?:${QUESTION_OPENERS.join('|')})(?![\\p{L}\\p{N}'’-]))`, 'iu');

/**
 * A question with its premise taken off: everything up to and including the first comma that is followed, after white
 * space, by a question word or an auxiliary, and the first letter of what is left capitalized ("Given what we know, who
 * pays?" is "Who pays?"). Null when there is no such comma.
 */
export function trimPremise(question: string): string | null {
  const m = BEFORE_THE_QUESTION.exec(question);
  if (!m) return null;
  const rest = question.slice(m[0].length);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** The fewest words a trimmed question may have and still stand as a question. */
export const TRIM_WORDS_MIN = 4;
/** Words that point at something before them, and refuse a trim only when nothing in what is left could be it. */
const NEEDS_ANTECEDENT = new Set(['they', 'them', 'their', 'theirs', 'he', 'she', 'him', 'her', 'hers', 'his', 'its', 'each', 'both', 'either', 'neither']);
/** Words that point with a noun after them, and refuse a trim unless that noun is named in what is left, the ask or the brief. */
const NEEDS_NOUN = new Set(['those', 'these', 'such']);
/** Words that refuse a trim wherever they stand: what they point at was in the premise. */
const ALWAYS_BACK = new Set(['former', 'latter', 'there']);
/** each, both, either and neither before one of these are determiners ("each party"), not words that point back. */
const QUANTIFIERS = new Set(['each', 'both', 'either', 'neither']);
const NOUN_AFTER_QUANTIFIER = new Set([
  'party', 'parties', 'side', 'sides', 'company', 'companies', 'team', 'teams', 'firm', 'firms',
  'option', 'options', 'clause', 'clauses', 'term', 'terms', 'deal', 'deals', 'one', 'of',
]);
/** "there" directly before or after one of these, or directly after one of the modals, is existential ("is there a date"). */
const BE_FORMS = new Set(['is', 'are', 'was', 'were', 'be', 'been']);
const MODALS = new Set(['would', 'could', 'should', 'might', 'will', 'can']);
/** Words that open a noun phrase. */
const DETERMINERS = new Set(['the', 'a', 'an', 'our', 'your', 'my', 'this', 'that', 'each', 'every', 'any', 'some', 'all', 'both', 'no']);
const POINTING = new Set([...NEEDS_ANTECEDENT, ...NEEDS_NOUN, ...ALWAYS_BACK, 'it']);
/** A word as the pointing lists know it: without a contraction after it ("they've" is "they"). */
const root = (t: Token) => t.key.split(/['’]/)[0];

/**
 * Whether a noun phrase stands before place `i` of a trimmed question: a determiner followed, within three words (and
 * before `i`), by a word of three letters or more that is not itself a pointing word; or a capitalized word that is not
 * the first word.
 */
function nounPhraseBefore(toks: Token[], i: number): boolean {
  for (let j = 0; j < i; j++) {
    if (j > 0 && capitalized(toks[j])) return true;
    if (DETERMINERS.has(toks[j].key) && toks.slice(j + 1, Math.min(j + 4, i)).some((t) => t.word.length >= 3 && !POINTING.has(root(t)))) return true;
  }
  return false;
}

/**
 * Whether a trimmed question leans on the premise taken off it: former, latter, there (unless existential: directly
 * before or after is, are, was, were, be or been, or directly after would, could, should, might, will or can) or
 * "the two" anywhere; "that" in
 * its first three words; "then" as its last word; they, them, their, theirs, he, she, him, her, hers, his, its, each,
 * both, either or neither (or one with a contraction after it), or "it" in its first four words, with no noun phrase
 * before it (each, both, either and neither directly before party, side, company, team, firm, option, clause, term or
 * deal, in either number, or "one" or "of", are determiners and do not point back); or those, these or such with no noun after it, or with a noun that neither what comes before it nor
 * `context` (the ask and the brief) names. "this", a later "it" and a later "that" are allowed.
 */
function leansOnPremise(rest: string, context: string): boolean {
  const toks = tokens(rest);
  if (toks.slice(0, 3).some((t) => t.key === 'that') || toks.at(-1)?.key === 'then') return true;
  const named = wordsOf(context);
  return toks.some((t, i) => {
    const w = root(t);
    if (QUANTIFIERS.has(w) && NOUN_AFTER_QUANTIFIER.has(toks[i + 1]?.key ?? '')) return false;
    const before = toks[i - 1]?.key ?? '';
    if (w === 'there' && (BE_FORMS.has(before) || MODALS.has(before) || BE_FORMS.has(toks[i + 1]?.key ?? ''))) return false;
    if (ALWAYS_BACK.has(w) || (w === 'the' && toks[i + 1]?.key === 'two')) return true;
    if (NEEDS_ANTECEDENT.has(w) || (w === 'it' && i < 4)) return !nounPhraseBefore(toks, i);
    if (NEEDS_NOUN.has(w)) {
      const noun = toks[i + 1];
      return noun === undefined || !sameWord(noun.key, new Set([...named, ...toks.slice(0, i).map((x) => x.key)]));
    }
    return false;
  });
}
/** A premise that sets up a change the question depends on: what is left would ask about a state that is not the case. */
const CHANGED_STATE = /^[\s"“‘']*(?:assuming|with|now\s+that|suppose|supposing|imagine|if|should|were|had)(?![\p{L}\p{N}'’-])/iu;
/** A hypothetical inside the text trimmed off: it belongs to the question, and trimming would lose it. */
const HYPOTHETICAL = /,\s*(?:if|unless|suppose|imagine|should)(?![\p{L}\p{N}'’-])/iu;
/** A quotation inside the text trimmed off: its commas are not the question's. */
const QUOTATION = /["“”‘]|(?:^|\s)'/u;
/** A comma followed by a question word, left in a trimmed question: the trim was made at the wrong comma. */
const LATER_QUESTION = new RegExp(`,\\s*(?:${QUESTION_WORDS.join('|')})(?![\\p{L}\\p{N}'’-])`, 'iu');

/**
 * The trimmed question the device may keep: `trimPremise`'s, only when it stands on its own. It is not taken when what is
 * left has fewer than four words, leans on the premise taken off it (`leansOnPremise`; `context` is the scenario's ask
 * and brief), or still holds a comma followed by a question word (the trim was made at the wrong comma). Nor when the
 * text trimmed off opens with assuming, with, now that, suppose, supposing, imagine, if, should, were or had (it sets up
 * a change the question depends on); holds a comma followed by if, unless, suppose, imagine or should (a hypothetical
 * the question needs); or holds a quotation mark. Null when not taken, or when there is no premise to trim.
 */
export function trimTaken(question: string, context = ''): string | null {
  const m = BEFORE_THE_QUESTION.exec(question);
  const rest = trimPremise(question);
  if (!m || rest === null) return null;
  const removed = m[0];
  if (tokens(rest).length < TRIM_WORDS_MIN) return null;
  if (leansOnPremise(rest, context) || LATER_QUESTION.test(rest)) return null;
  if (HYPOTHETICAL.test(removed) || QUOTATION.test(removed)) return null;
  if (CHANGED_STATE.test(removed)) return null;
  return rest;
}

/** Words that end in a full stop without ending a sentence: the abbreviations a question may use, written without their stops. */
const SENTENCE_ABBREVIATIONS = new Set(['e.g', 'i.e', 'vs', 'mr', 'mrs', 'ms', 'dr', 'jr', 'sr']);
/** The company suffixes that do not end a question's sentence before a capital ("Does Brightwater Corp. Legal need to sign?"). */
const QUESTION_COMPANY_SUFFIXES = new Set(['inc', 'corp', 'ltd', 'llc', 'co']);
/**
 * Words that end in a full stop as an abbreviation only when the next word starts in lower case ("Halden Inc. wants it"):
 * before a capital the stop ends the sentence ("We signed with Halden Inc. Who pays?"). A company's suffix or "etc." is as
 * often the last word of a sentence as not, and a sentence that goes on after one goes on in lower case.
 */
const ABBREVIATIONS_BEFORE_LOWER = new Set(['etc', 'inc', 'ltd', 'co', 'corp', 'llc']);
/** A month's short form, as written ("Dec", "Sept"): before a digit its stop never ends a sentence ("by Dec. 15"). */
const MONTH_SHORT = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)$/;
/** Closing marks that may stand after a sentence's end and belong to it, markdown emphasis (`*`, `_`) included. */
const CLOSERS = new Set([')', ']', '"', "'", '”', '’', '*', '_']);

/**
 * The sentences of a text, each trimmed. A sentence ends at ".", "!" or "?" (with any closing quotation mark or bracket
 * after it) followed by white space, outside a quotation in double quotation marks ("…" or “…”), or at the end of such a
 * quotation that itself ends with one of them. So a decimal ("3.5")
 * never ends one (no space follows), nor a question mark inside a quoted phrase, nor a full stop after a single letter or
 * dotted initials ("U.S.", "J."), or after an abbreviation of SENTENCE_ABBREVIATIONS ("e.g.", "Mr."); after a company's
 * suffix or "etc." only when the next word starts in lower case; after "no" only before a digit ("No. 5"); after "St" only
 * before a capital ("St. Louis"); after a month's short form before a digit ("Dec. 15"), in any sentence; after a company
 * suffix, or a capitalised word of five letters or fewer before a digit ("Sec. 2"), only inside a sentence that opens as a
 * question (a question word or an auxiliary, after "And", "But", "So" or "Or" if one comes first) and has no question mark
 * yet ("Would Sec. 2 still apply?", "And would Sec. 2 still apply?"). An ordinal ("the 1st.") ends one. Its stated miss:
 * a sentence that truly ends with "U.S.", a single letter ("Exhibit B.") or one of SENTENCE_ABBREVIATIONS runs on into the next.
 */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const closes = (ch === '”' || ch === '"') && quoted;
    if (ch === '“') quoted = true;
    else if (ch === '”') quoted = false;
    else if (ch === '"') quoted = !quoted;
    // A quotation that ends with a sentence's end, and white space after it, ends the sentence it stands in.
    const quoteEnds = closes && i > 0 && '.!?'.includes(text[i - 1]);
    if (quoted || (!'.!?'.includes(ch) && !quoteEnds)) continue;
    let j = i + 1;
    while (j < text.length && CLOSERS.has(text[j])) j++;
    if (j < text.length && !/\s/.test(text[j])) continue;
    if (ch === '.') {
      // The word before the stop, with its digits ("1st" is an ordinal, never "st"), and the first mark of the next word.
      const raw = /[\p{L}\p{N}.]+$/u.exec(text.slice(start, i))?.[0] ?? '';
      const before = raw.toLowerCase();
      const next = /^\s*(\S)/u.exec(text.slice(j))?.[1] ?? '';
      if (/^(?:\p{L}\.)*\p{L}$/u.test(before) || SENTENCE_ABBREVIATIONS.has(before)) continue;
      if (ABBREVIATIONS_BEFORE_LOWER.has(before) && !/\p{Lu}/u.test(next)) continue;
      // "No. 5": "no" is an abbreviation only before a digit; "said no." ends a sentence.
      if (before === 'no' && /\d/.test(next)) continue;
      // "Dec. 15": a month's short form before a digit, in any sentence.
      if (MONTH_SHORT.test(raw) && /\d/.test(next)) continue;
      // Inside a sentence that opens as a question and has no question mark yet, a stop after a company suffix ("Inc.", "Corp.")
      // or after a capitalised word of five letters or fewer that a digit follows ("Sec. 2") does not end it: "Would Sec. 2
      // still apply?" is one sentence. "What matters is the notice to Acme. Which first?" still splits.
      if (
        (QUESTION_COMPANY_SUFFIXES.has(before) || (/^\p{Lu}\p{L}{0,4}$/u.test(raw) && /\d/.test(next))) &&
        QUESTION_OPENING.test(text.slice(start, i)) && !text.slice(start, i).includes('?')
      ) continue;
      // "St. Louis": "St", written so, before a capital; "the 1st." ends a sentence.
      if (raw === 'St' && /\p{Lu}/u.test(next)) continue;
    }
    const sentence = text.slice(start, j).trim();
    if (sentence !== '') out.push(sentence);
    start = j;
    i = j - 1;
  }
  const rest = text.slice(start).trim();
  if (rest !== '') out.push(rest);
  return out;
}

/** A ";" before a question word or an auxiliary: each one ends a clause the lead-in rule reads as a sentence. */
const SEMICOLON_LEAD = new RegExp(`;(?=\\s*["“'‘(]?(?:${QUESTION_OPENERS.join('|')})(?![\\p{L}\\p{N}'’-]))`, 'iu');

/**
 * A question as the lead-in rule reads it: `question`, the sentence that ends in a question mark (the last such, or the
 * last sentence when none does), and `leadIn`, every other sentence, wherever it stands ("What is each side trying to keep
 * safe? Corvane has said no to escrow." has one, after the question). Inside the question's sentence, and in this rule
 * only, a first clause that ends in ";" before a question word or an auxiliary is read as a lead-in sentence ("Corvane will
 * not agree to escrow; what is each side trying to keep safe?"); the question is then what follows that ";",
 * its first letter capitalized, and any later ";" stays in it. A first clause that itself opens with a question word or an
 * auxiliary is no lead-in: the sentence is left whole. A colon or a dash is not read so. The shared splitter (`sentencesOf`) is unchanged.
 */
export function leadInOf(question: string): { leadIn: string[]; question: string } {
  const sentences = sentencesOf(question);
  if (sentences.length === 0) return { leadIn: [], question: question.trim() };
  const asked = sentences.findLastIndex((x) => x.endsWith('?'));
  const at = asked >= 0 ? asked : sentences.length - 1;
  const leadIn = sentences.filter((_, k) => k !== at);
  const own = sentences[at];
  const clauses = own.split(SEMICOLON_LEAD).map((x) => x.trim());
  // A clause that itself opens as a question is no lead-in: the question is whole from there ("What changes if escrow is
  // refused; does the fee move at all?").
  if (clauses.length === 1 || QUESTION_OPENING.test(clauses[0])) return { leadIn, question: own };
  const rest = clauses.slice(1).join('; ');
  const before = clauses[0] === '' ? [] : [clauses[0]];
  return { leadIn: [...leadIn.slice(0, at), ...before, ...leadIn.slice(at)], question: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

/**
 * The words of a question's lead-in (`leadInOf`: every sentence but the question's own, and a clause before ";") that tell
 * the learner something only a fact holds: a word
 * of four letters or more that is not on the card index's STOP_WORDS (the content words the index and `stemMeant` compare),
 * or a figure (as the "part of a fact" rule reads one),
 * that a fact's text holds and the title, the ask (name, role and text) and the brief do not, a word in another number
 * counting as the same word. Only the facts' text is read, never their why. Empty when there is no lead-in or it tells nothing.
 */
export function leadInTells(question: string, s: Pick<Scenario, 'title' | 'ask' | 'brief' | 'facts'>): string[] {
  const parts = leadInOf(question).leadIn;
  if (parts.length === 0) return [];
  const leadIn = parts.join(' ');
  // The title is told text, as the older rules beside this one read it (a missing title reads as none).
  const told = wordsOf([s.title, s.ask.name, s.ask.role, s.ask.text, s.brief].join('\n'));
  const factWords = new Set(s.facts.flatMap((f) => tokens(f.text).map((t) => t.key)));
  const words = [...new Set(tokens(leadIn).filter((t) => t.word.length >= 4 && !STOP_WORDS.has(t.key)).map((t) => t.key))].filter((k) => sameWord(k, factWords) && !sameWord(k, told));
  const toldFigures = figuresWithCompounds(`${s.title ?? ''}\n${s.ask.text}\n${s.brief}`);
  const factFigures = new Set(s.facts.flatMap((f) => [...figuresWithCompounds(f.text)]));
  const figures = [...figuresOf(leadIn, true)].filter((n) => factFigures.has(n) && !toldFigures.has(n));
  return [...words, ...figures];
}

/**
 * Whether a question's lead-in may stay: there is none, or it is one sentence that tells nothing (`leadInTells`). Two or
 * more sentences besides the question are a lead-in that tells, whatever they hold.
 */
export function leadInStays(question: string, s: Pick<Scenario, 'title' | 'ask' | 'brief' | 'facts'>): boolean {
  const n = leadInOf(question).leadIn.length;
  return n === 0 || (n === 1 && leadInTells(question, s).length === 0);
}

/** The demonstratives that point back with a noun after them ("that assumption", "this reach", "those terms", "such a cap"). */
const DEMONSTRATIVES = new Set(['that', 'this', 'those', 'these', 'such']);
/**
 * The nouns that name the situation itself: "this deal" and "these terms" point at the matter the learner is in, which the scenario holds
 * whatever words it uses for it, and not at a sentence cut from the question. Only after "this" or "these".
 */
export const SITUATION_NOUNS: ReadonlySet<string> = new Set([
  'deal', 'agreement', 'contract', 'situation', 'draft', 'matter', 'request', 'arrangement', 'transaction', 'negotiation', 'partnership',
  'engagement', 'document', 'paper', 'case', 'terms', 'clause', 'conversation', 'date', 'proposal', 'timeline', 'discussion', 'review', 'call', 'meeting',
]);
/**
 * Words that may stand right before a "that" or a "this" that is itself the pointing word: a question word, a conjunction (not "if") or a
 * preposition. After any other word (a noun: "a clause that limits"; a verb: "say that the buyer wants"; an auxiliary or "if": "is that
 * acceptable", "does this mean", "if that happens", where it is the subject of the question's own clause) it points to nothing: a stated
 * miss, a "that" after a verb that is itself a demonstrative ("What changes that?"), and "Is that assumption sound?".
 */
const BEFORE_POINTING_THAT = new Set([
  ...QUESTION_WORDS, 'and', 'or', 'but', 'than', 'as', 'about', 'of', 'for', 'on', 'in', 'to', 'with', 'by', 'from', 'at', 'into', 'over', 'under',
  'after', 'before', 'against', 'around', 'through', 'beyond', 'between', 'without', 'within', 'despite', 'given', 'like', 'not', 'only', 'even',
]);

/** Plain verbs that are no noun: "this mean", "that tell". */
const PLAIN_VERBS = new Set(['mean', 'means', 'tell', 'tells', 'imply', 'implies', 'seem', 'seems', 'say', 'says', 'happen', 'happens', 'remain', 'remains']);
/**
 * Whether a word after a demonstrative is a verb or an adjective by its form, and so no noun: a participle in "-ed" of five letters or more
 * ("answered", "agreed", "guaranteed"; "shed" and "seed" are nouns), an adjective in "-able", "-ible", "-ful", "-ous", "-ual", "-less" or
 * "-ical" ("acceptable", "careful", "unusual"), or one of `PLAIN_VERBS`.
 */
const verbOrAdjective = (key: string) => (key.length >= 5 && key.endsWith('ed')) || /(?:able|ible|ful|ous|ual|less|ical)$/.test(key) || PLAIN_VERBS.has(key);

/**
 * The words by which a question points back at something it does not name (Task 59), as written, or null. The form: a word of "that, this,
 * those, these, such" (a "that" only where the word before it is one of `BEFORE_POINTING_THAT` or it opens the question; "such" not before
 * "as") followed by a noun (the first content word after it; an article after "such" is passed over), where that noun is held nowhere else
 * in the question, nor in `context` (the ask and the brief, which the learner reads), in either number; and, after "this" or "these" only,
 * not a noun that names the situation (`SITUATION_NOUNS`: "this deal"). A bare "this", "that", "it", "they" or "them" is not read: with no
 * noun after it, nothing says what is missing. The first such phrase is returned.
 */
export function pointingBack(rest: string, context = ''): string | null {
  const toks = tokens(rest);
  const told = wordsOf(context);
  for (const [i, t] of toks.entries()) {
    const w = root(t);
    if (!DEMONSTRATIVES.has(w)) continue;
    if ((w === 'that' || w === 'this') && i > 0 && !BEFORE_POINTING_THAT.has(toks[i - 1].key)) continue;
    let at = i + 1;
    if (w === 'such') {
      if (toks[at]?.key === 'as') continue;
      if (toks[at] !== undefined && ['a', 'an', 'the'].includes(toks[at].key)) at++;
    }
    const noun = toks[at];
    const isNoun = noun !== undefined && noun.word.length >= 3 && !STOP_WORDS.has(noun.key) && !POINTING.has(root(noun)) && !DETERMINERS.has(noun.key) && !verbOrAdjective(noun.key);
    if (!isNoun) continue;
    // The noun as the lists know it: without a possessive ("deal's" is "deal").
    const key = root(noun);
    if ((w === 'this' || w === 'these') && sameWord(key, SITUATION_NOUNS)) continue;
    const elsewhere = new Set([...toks.filter((_, k) => k !== at && k !== i).map(root), ...told]);
    if (!sameWord(key, elsewhere)) return rest.slice(t.at, noun.at + noun.word.length).replace(/\s+/g, ' ');
  }
  return null;
}

/** What the model is told of a question that points back to something only the sentence before it says (`pointingBack`). `words`: the pointing words as the reply wrote them. */
export const pointsBackSays = (words: string) =>
  `the question points back to something only the sentence before it says ("${words.slice(0, POINTS_BACK_WORDS_MAX)}"): write one question that names what it means, with no sentence before it`;
/** The most characters of the pointing words the line quotes: with them the line fits `FEEDBACK_LINE_MAX` under any field's name. */
export const POINTS_BACK_WORDS_MAX = 30;
/** The head of that line: what tells it from every other line the model is sent. */
export const POINTS_BACK_HEAD = 'the question points back to something only the sentence before it says (';
/** The pointing words a `pointsBackSays` line quotes, or null for any other line. */
export const pointsBackWordsOf = (says: string | null): string | null => (says?.startsWith(POINTS_BACK_HEAD) === true ? /^[^"]*"([^"]*)"/.exec(says)?.[1] ?? null : null);
/** The developer's sentence for a question with no sentence before it that still points back, on a re-ask that followed that line. */
const POINTS_BACK_ALONE = (words: string) => `points back to "${words}", which nothing in the question, the ask or the brief names`;

/**
 * The question's own sentence alone (`leadInOf`: the sentence that ends in a question mark, or what follows a lead-in
 * clause's ";", capitalized), as the device may keep it in place of a lead-in that tells: only when there is a
 * lead-in, the question ends in a question mark and it stands on its own by the tests a trimmed premise passes: four
 * words or more, not leaning on what was cut (`leansOnPremise`; `context` is the ask and the brief), and nothing cut that
 * holds a quotation mark, a hypothetical after a comma, or opens with a change the question depends on ("Suppose…",
 * "If…"); nor when what is kept still holds a comma followed by a question word, as `trimTaken` refuses ("Without escrow,
 * who carries the risk?" keeps a leading clause that may carry what was cut); nor when what is kept points back at a noun it does not
 * hold itself (`pointingBack`, Task 59). Null when not taken.
 */
export function lastSentenceTaken(question: string, context = ''): string | null {
  const { leadIn, question: rest } = leadInOf(question);
  if (leadIn.length === 0) return null;
  const removed = leadIn.join(' ');
  if (!rest.endsWith('?')) return null;
  if (tokens(rest).length < TRIM_WORDS_MIN || leansOnPremise(rest, context) || LATER_QUESTION.test(rest)) return null;
  if (QUOTATION.test(removed) || HYPOTHETICAL.test(removed) || CHANGED_STATE.test(removed)) return null;
  // What was cut may hold what the question points back to ("that assumption"): then the sentence is not cut; the reply is asked again (Task 59).
  if (pointingBack(rest, context) !== null) return null;
  return rest;
}

/** The describing words by which a text says a name is made up (ruling P-4). */
export const MADE_UP_WORDS: readonly string[] = ['invented', 'fictional', 'fictitious', 'made-up', 'made up', 'imaginary'];
const MADE_UP = `(?:${MADE_UP_WORDS.map((w) => w.replace(/ /g, '\\s+')).join('|')})`;
/** The words after a describing word that end the rewrite: "a fictional and unnamed vendor", "an invented one". */
const NOT_A_NOUN = `(?!(?:[Aa]nd|[Oo]r|[Oo]ne)(?![\\p{L}\\p{N}'’-]))`;
/**
 * "a" or "an", one of those words in lower case (a name such as "Imaginary Friends Studio" is left alone), a comma after it
 * if any, and the word after it, which stays, with any opening quotation mark before it; not when that word is "and", "or"
 * or "one".
 */
const ARTICLE_MADE_UP = new RegExp(`(?<![\\p{L}\\p{N}'’-])(a|an|A|An|AN)\\s+${MADE_UP}(?:\\s*,)?\\s+${NOT_A_NOUN}(?=["“'‘]?([\\p{L}\\p{N}][\\p{L}\\p{N}'’,.-]*))`, 'gu');
/**
 * "the", one of those words in lower case and a comma after it if any, before at most two words in lower case, none of them
 * on STOP_WORDS (checked in `withoutMadeUp`), and then a capital ("the invented consulting firm Ferrowind"): a name follows,
 * so the word says the name is made up. Otherwise the word is left ("The invented feature belongs to Keystone.", "the
 * hypothetical where Keystone fails"). "hypothetical" is not one of the describing words: in this field it is an ordinary noun.
 */
const THE_MADE_UP = new RegExp(`(?<![\\p{L}\\p{N}'’-])(the|The|THE)\\s+${MADE_UP}(?:\\s*,)?\\s+${NOT_A_NOUN}(?=((?:\\p{Ll}[\\p{L}\\p{N}'’-]*\\s+){0,2})\\p{Lu})`, 'gu');
/** One of those words alone in brackets after a name: "Ferrowind Security (invented)". */
const BRACKETED_MADE_UP = new RegExp(`\\s*\\(\\s*${MADE_UP}\\s*\\)`, 'giu');
/**
 * Words that open with a vowel letter and take "a", the "u" said "you" or the "o" said "w": eu-, one, once, ubi-, uni-,
 * unan-, us- or ut- or ur- before a vowel ("a user", "a usual", "a utility", "a ubiquitous", "a unit", "a European", "a
 * one-off"). Not covered: rarer words of the kind ("a ukulele", "a urethane").
 */
const A_BEFORE_VOWEL = /^(?:eu|one|once|ubi|uni|unan|us[aeiou]|ut[aeiou]|ur[aeiou])/i;
/** Words that open with a silent h and take "an". */
const AN_BEFORE_H = /^(?:hour|honest|honor|heir)/i;
/** Capital letters whose name opens with a vowel sound: "an AI startup", "an SDK". */
const AN_LETTERS = /^[AEFHILMNORSX]/;

/**
 * Whether a number opens with a vowel sound when read: "eight…" (any number whose first digit is 8: 8, 80 to 89, 800 to
 * 899, 8,000 …), or "eleven" and "eighteen" as its first word (11 or 18 followed by a multiple of three digits: 11, 18,
 * 11,000, 18,000,000). Commas are ignored; only the whole part counts ("8.5" is "eight point five").
 */
function numberTakesAn(word: string): boolean {
  const whole = /^[\d,]+/.exec(word)?.[0].replace(/,/g, '') ?? '';
  if (whole === '') return false;
  return whole.startsWith('8') || ((whole.startsWith('11') || whole.startsWith('18')) && whole.length % 3 === 2);
}

/** The article a word takes: "an" before a vowel sound, by the letter or number it opens with and the lists above. */
function articleBefore(word: string): 'a' | 'an' {
  if (/^\d/.test(word)) return numberTakesAn(word) ? 'an' : 'a';
  if (/^\p{Lu}{2,}/u.test(word.replace(/[^\p{L}]/gu, '').slice(0, 2))) return AN_LETTERS.test(word) ? 'an' : 'a';
  if (AN_BEFORE_H.test(word)) return 'an';
  return /^[aeiou]/i.test(word) && !A_BEFORE_VOWEL.test(word) ? 'an' : 'a';
}

/**
 * A text with every "a" or "an" + invented, fictional, fictitious, made-up or imaginary (in lower case) + a word
 * rewritten with the describing word gone (and a comma after it) and the article fitted to the word after it, its first
 * letter's case kept ("an invented consulting firm" is "a consulting firm", "an invented, boutique consulting firm" is "a
 * boutique consulting firm", "A fictional AI startup" is "An AI startup", "an invented 8-person team" is "an 8-person team",
 * `an invented "Pro" tier` is `a "Pro" tier`); "the" + such a word before a name (`THE_MADE_UP`: "the invented consulting
 * firm Ferrowind" is "the consulting firm Ferrowind"); and every such word alone in brackets, in any case, taken out
 * ("Ferrowind Security (invented)" is "Ferrowind Security"). Not when the word after is "and", "or" or "one" ("a fictional
 * and unnamed vendor", "an invented one" stay). Nothing else is touched: "invented by", "the invention", "made up of", a name
 * written with a capital ("an Imaginary Friends Studio license"). The stated cost: a true "an invented condition" or "an
 * imaginary line" is rewritten too.
 */
export function withoutMadeUp(text: string): string {
  return text
    .replace(THE_MADE_UP, (m: string, article: string, between: string) =>
      (between.split(/\s+/).filter(Boolean).some((w) => STOP_WORDS.has(w)) ? m : `${article} `))
    .replace(ARTICLE_MADE_UP, (_m, article: string, next: string) => {
      const fitted = articleBefore(next);
      return `${/^\p{Lu}/u.test(article) ? fitted.charAt(0).toUpperCase() + fitted.slice(1) : fitted} `;
    })
    .replace(BRACKETED_MADE_UP, '');
}

/** The least share of a stem's words of four letters or more that a question must hold, in order, to mean that stem. */
export const STEM_MATCH_MIN = 0.7;

/**
 * The stem a question means: of `stems`, the one whose words of four letters or more the question (its premise taken off
 * as `trimPremise` takes it) holds the largest share of, in the stem's order, a word in another number counting as the
 * same word. Only a share of at least 0.7 that no other stem ties counts. A stem longer than a reply's question may be is
 * never one, nor a stem whose words of four letters or more number less than half the question's: a long question holds
 * most of a short stem by chance. Null when none.
 */
export function stemMeant(question: string, stems: readonly string[]): string | null {
  const body = tokens(trimPremise(question) ?? question);
  const held = body.map((t) => t.key);
  const long = body.filter((t) => t.word.length >= 4).length;
  const alike = (a: string, b: string) => a === b || sameWord(a, new Set([b]));
  const share = (stem: string) => {
    const words = tokens(stem).filter((t) => t.word.length >= 4).map((t) => t.key);
    if (words.length === 0 || long > 2 * words.length) return 0;
    // The longest run of the stem's words the question holds in the same order.
    let row = new Array<number>(held.length + 1).fill(0);
    for (const w of words) {
      const next = [0];
      for (let j = 1; j <= held.length; j++) next[j] = alike(w, held[j - 1]) ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
      row = next;
    }
    return row[held.length] / words.length;
  };
  const scored = stems.filter((s) => tidy(s).length <= QUESTION_MAX).map((stem) => ({ stem, share: share(stem) }));
  const best = Math.max(0, ...scored.map((x) => x.share));
  const top = scored.filter((x) => x.share === best);
  return best >= STEM_MATCH_MIN && top.length === 1 ? top[0].stem : null;
}

const same = (a: string) => a.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * What the model is told of a notice whose label repeats an earlier point's label (`labelsRepeat`). The one line that
 * quotes a label: no list of earlier labels is shown to the model, so without the label it cannot know which it repeated.
 * The label is an earlier point's, already kept, not this reply's own text. With an 80-character label it fits
 * `FEEDBACK_LINE_MAX` whole under any of the three notices' names (199 characters at most, under the second's).
 */
export const repeatSays = (earlier: string) => `says what "${earlier}" already credits on an earlier question; write a different specific here, label and text`;
/** What the model is told of a notice that keeps the text of one refused as a repeat for this point (ruling R-1). */
export const KEPT_REFUSED_SAYS = 'has a new label over the same text that was refused; write a different specific, label and text';
/** The developer's sentence of the repeat rule: what tells its finding from every other on a notice. */
const CREDITED = /^points\.\d+\.notices\.(\d+)\.label: repeats ".*", a label of point \d+; one observation is credited once$/s;

/** A notice text as the repeat memory compares it: its words in order, case, spacing and punctuation aside. */
const textKey = (a: string) => sequence(a);

/** The notices of a point reply, in the order the reply writes them (key, second, third). */
const noticesOf = (v: WrittenPoint) => [v.key, v.second, ...(v.third ? [v.third] : [])];

/**
 * The texts (as `textKey` reads them) of the notices of `point` that `findings` refuse as a repeat of an earlier point's
 * label, each with the label it was refused under (as `textKey` reads it).
 */
export function refusedRepeatTexts(point: WrittenPoint, findings: Finding[]): { text: string; label: string }[] {
  const notices = noticesOf(point);
  return findings.flatMap((f) => {
    const m = CREDITED.exec(f.problem);
    const n = m ? notices[Number(m[1])] : undefined;
    return n ? [{ text: textKey(n.text), label: textKey(n.label) }] : [];
  });
}

/**
 * A finding for each notice of `point` (at `points.{index}`) whose text is one already refused as a repeat for this point,
 * in an earlier reply (`refused`: text to the label it was refused under, both as `textKey` reads them), under a label that
 * is not the one it was refused under. A new label over the same text is the same observation; the same label is refused
 * by the repeat rule itself, which says so.
 */
export function keptRefusedFindings(point: WrittenPoint, index: number, refused: ReadonlyMap<string, string>): Finding[] {
  return noticesOf(point).flatMap((n, j) => (refused.has(textKey(n.text)) && refused.get(textKey(n.text)) !== textKey(n.label)
    ? [{ path: `points.${index}.notices.${j}`, problem: `points.${index}.notices.${j}.text: keeps the text of a notice refused as a repeat in an earlier reply for this point`, says: KEPT_REFUSED_SAYS }]
    : []));
}

/** The least share of the shorter label's content words that the other label must hold for the two to name one observation. */
export const LABEL_REPEAT_MIN = 0.8;
/** A label's content words: of three letters or more, not on the card index's STOP_WORDS, each once. */
const labelWords = (label: string) => [...new Set(tokens(label).map((t) => t.key).filter((k) => k.length >= 3 && !STOP_WORDS.has(k)))];

/**
 * Whether two labels name one observation: the longer holds at least 0.8 of the shorter's content words, a word in another
 * number counting as the same word ("Flagged offshore console access exposure" and "Flagged offshore console access for
 * review", four of five). Measured on 20 real scenarios (896 cross-point pairs): it catches the offshore-access triple and
 * one more pair, all four true repeats; it misses two notices that say one thing in other words.
 */
export function labelsRepeat(a: string, b: string): boolean {
  const [short, long] = [labelWords(a), labelWords(b)].sort((x, y) => x.length - y.length);
  if (short.length === 0) return false;
  const held = new Set(long);
  return short.filter((w) => sameWord(w, held)).length / short.length >= LABEL_REPEAT_MIN;
}
const sameFact = (a: string) => same(a).replace(/\.$/, '');
/** A text's words in order, lower-cased, so one text can be found whole inside another whatever the case and punctuation. */
const sequence = (a: string) => ` ${tokens(a).map((t) => t.key).join(' ')} `;

/** The number of single-letter edits (insert, delete, change) that turn one word into the other. */
function edits(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The shortest a second form of a name may be: "Aeg" of "AegisFlow". */
export const NAME_FORM_MIN = 3;
const NAME_TWO_WAYS = "writes a party's name two ways; write each name the same way every time";
/** A name with an inner capital: a capital letter straight after a lower-case one ("LuminaConnect", "AegisFlow"). */
const INNER_CAPITAL = /\p{Ll}\p{Lu}/u;
/** A word written entirely in capitals (digits allowed after the first letter): an acronym, never a second form of a name. */
const ALL_CAPITALS = /^\p{Lu}[\p{Lu}\d]*$/u;

/**
 * A name written a second way, once. Only names with an inner capital are compared (a word of the ask or the brief such
 * as "LuminaConnect", "AegisFlow", "NexusStream"): an ordinary capitalized word is as often a role or a team ("Engineer"
 * and "Engineering", "Partner" and "Partnerships") as a name, so a name with no inner capital ("Tidewell", "Stratos")
 * is never compared, and a second form of one is not caught. That is the rule's stated miss.
 *
 * A capitalized word that is not first in its sentence, in the ask, the brief or a fact (its text or why), that appears
 * exactly once in the situation, is a second form of such a name N when it is not N and is a proper start of N of three
 * letters or more ("Aeg" of "AegisFlow"), or shares N's first three letters and is within three edits of it (within a
 * third of the longer word's letters, for a long name: "LumallyConnect" of "LuminaConnect" is four). The exception is N's
 * own first part, up to an inner capital ("Zenith" of "ZenithSystems", "Nebula" of "NebulaStream"): a short form, and
 * accepted. A possessive is compared without its "'s", and a word in another number is the same word. Two names that
 * are close, each used more than once, are two names. An acronym is never a second form: a word written entirely in
 * capitals ("AEG"), or a standard on STANDARDS_NOT_PARTIES, compared as that list is ("IoT" beside "IoTFlow", "SaaS"
 * beside "SaaSFlow"). The stated miss of that: a mangled form written entirely in capitals ("AEGSI") is not refused.
 */
export function nameWrittenTwoWays(s: Scenario): Finding[] {
  const names = new Map<string, string>();
  for (const t of [...tokens(s.ask.text), ...tokens(s.brief)]) if (INNER_CAPITAL.test(t.word) && !names.has(t.key)) names.set(t.key, t.word);
  const counts = new Map<string, number>();
  for (const [, value] of situationStrings(s)) for (const t of tokens(value)) counts.set(t.key, (counts.get(t.key) ?? 0) + 1);
  const shortForms = (word: string) => [...word.matchAll(/(?<=\p{Ll})\p{Lu}/gu)].map((m) => word.slice(0, m.index).toLowerCase());
  const out: Finding[] = [];
  const fields: Located[] = [['ask.text', s.ask.text], ['brief', s.brief], ...s.facts.flatMap((f, i): Located[] => [[`facts.${i}.text`, f.text], [`facts.${i}.why`, f.why]])];
  for (const [path, value] of fields) {
    const seen = new Set<string>();
    for (const t of tokens(value)) {
      if (t.first || !capitalized(t) || t.word.length < NAME_FORM_MIN || seen.has(t.key)) continue;
      if (counts.get(t.key) !== 1) continue;
      if (ALL_CAPITALS.test(t.word) || isStandard(t.word)) continue;
      const of = [...names].find(([n, word]) => {
        if (n === t.key || sameWord(t.key, new Set([n])) || shortForms(word).includes(t.key)) return false;
        if (n.startsWith(t.key)) return true;
        return n.slice(0, 3) === t.key.slice(0, 3) && edits(t.key, n) <= Math.max(3, Math.floor(Math.max(n.length, t.key.length) / 3));
      });
      if (of === undefined) continue;
      seen.add(t.key);
      out.push(found(path, `writes "${t.word}", a second form of "${of[1]}"; write each name the same way every time`, NAME_TWO_WAYS));
    }
  }
  return out;
}

/**
 * The rules that concern the situation alone, over an assembled scenario. `line`: the anchor's trigger
 * line the situation prompt gave, or null when it gave none.
 */
/** The end of a sentence: a full stop, a question mark or an exclamation mark, then any closing quotation marks or brackets. */
const SENTENCE_END = /[.?!]["'”’)\]]*$/u;
/** What the device tells the model of a brief or an ask that does not end at the end of a sentence. */
export const UNFINISHED_SAYS = 'stops in the middle of a sentence; write it shorter, and end it on a complete sentence';
/** The most words a sign-off after a message's last sentence may hold. */
const SIGN_OFF_WORDS_MAX = 4;
/** A message that ends, after a sentence, with a short sign-off whose last word is the colleague's own first name ("Thanks, Jonas"). */
function signsOff(text: string, name: string): boolean {
  const tail = /[.?!]["'”’)\]]*\s+([^.?!]+)$/u.exec(text)?.[1];
  const said = tail?.match(/[\p{L}\p{N}'’-]+/gu) ?? [];
  const first = name.trim().split(/\s+/)[0]?.toLowerCase();
  return said.length > 0 && said.length <= SIGN_OFF_WORDS_MAX && said.at(-1)!.toLowerCase() === first;
}

/** The determiners that make the words after them their possessor's ("their exclusivity demand"); a name's "'s" is one too (`presupposedIn`). */
const POSSESSIVE_WORDS: ReadonlySet<string> = new Set(['their', 'its', 'his', 'her']);
/** The words before an "'s" that make it a contraction, never a possessive ("it's", "what's", "let's"). */
const CONTRACTED_S: ReadonlySet<string> = new Set([...PRONOUNS, 'let', 'where', 'when', 'why', 'how']);
/** The words after "her" that make it the object of a verb ("send her the contract", "give her our draft"), with STOP_WORDS. */
const OBJECT_NEXT: ReadonlySet<string> = new Set(['the', 'a', 'an', 'our', 'my', 'your', 'his', 'its', 'some', 'any', 'no', 'one', 'two', 'three']);
/** How many words after a possessive it takes for granted ("their exclusivity demand", "Vaultbound's existing publisher obligations"). */
export const PRESUPPOSED_WINDOW = 2;
/** The model's line for a suggested question that takes its own fact for granted, after the quoted words. */
const ASSUME_NOT = 'ask it without assuming that';

/**
 * The words a question takes for granted that only its own fact tells (Task 20, ruling R-T20-1), each once by its key, in the
 * question's order. A word counts when it stands within PRESUPPOSED_WINDOW words after a possessive ("their", "its", "his", "her",
 * or a word with "'s" that is not a contraction such as "it's" or "what's"), has four letters or more and is not on STOP_WORDS,
 * and `fact` holds it while `told` (the title, the colleague's name and role, the ask and the brief) does not, compared as
 * `holdsAsWord` compares. A possessive names a thing as already there and already someone's: "their exclusivity demand" tells the
 * learner there is a demand for exclusivity, which is what the fact is for them to find.
 *
 * Why a possessive and not every shared word: over the 2,826 suggested questions of the 471 written scenarios on record, a word
 * shared with its fact and told nowhere stands in 41% of them, nearly all the question's own subject ("Where is the data
 * processed?" of a fact on where the data is processed); behind a possessive, 1.8%. Its stated misses: a word behind "the" ("When
 * does the exclusivity period end?"), and the whole of a "why" question ("Why does Harborline want exclusivity?"). A possessive
 * before an attribute every party has ("their cash", "its customers") is refused too: the re-ask costs one call, and the reworded
 * question asks without it.
 */
export function presupposedIn(question: string, fact: string, told: string, colleague = ''): string[] {
  const toks = tokens(question);
  const factKeys = keysWithParts(fact);
  const toldKeys = keysWithParts(told);
  const colleagueKey = colleague.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const possessive = (i: number): boolean => {
    const t = toks[i];
    // "her" before an article, a determiner or another stop word is the object of a verb ("send her the contract"), not a possessive.
    if (t.key === 'her') return !(toks[i + 1] && (OBJECT_NEXT.has(toks[i + 1].key) || STOP_WORDS.has(toks[i + 1].key)));
    if (POSSESSIVE_WORDS.has(t.key)) return true;
    const raw = /^[\p{L}\p{N}'’-]+/u.exec(question.slice(t.at))?.[0] ?? '';
    // The colleague's own name with "'s" names the learner's own side's thing, which the question may name (review L3).
    return /['’]s$/iu.test(raw) && !CONTRACTED_S.has(t.key) && t.key !== colleagueKey;
  };
  const out: string[] = [];
  toks.forEach((_, i) => {
    if (!possessive(i)) return;
    for (const t of toks.slice(i + 1, i + 1 + PRESUPPOSED_WINDOW)) {
      if (t.first) break;
      const parts = [t.key, ...(t.key.includes('-') ? t.key.split('-') : [])];
      const gives = parts.some((k) => k.length >= PRESUPPOSED_LETTERS && !STOP_WORDS.has(k) && holdsAsWord(k, factKeys) && !holdsAsWord(k, toldKeys));
      if (gives && !out.includes(t.key)) out.push(t.key);
    }
  });
  return out;
}

/**
 * The facts whose suggested question the rule reads. Over the 471 written scenarios on record the rule found 55 questions, of which
 * 18 by reading take a fact for granted; on "who", "where" and "how" questions the possessive mostly names the thing whose person,
 * place or amount is asked ("Where are DSI's assets located?", "Who on Westmark's side…", "Lumora's cash"): 6 of 35 there, against
 * 12 of 20 on "what", "when" and "why". Read only on those three, the rule refuses 20 questions in 471 scenarios, 12 of them rightly.
 */
export const PRESUPPOSED_WORDS: ReadonlySet<string> = new Set(['what', 'when', 'why']);

/** The head of the problem `presupposedFindings` gives, for a reader of a run's record (the runner counts them). */
export const PRESUPPOSED_PROBLEM = /^suggestions\.\d+\.text: takes for granted /;

/** Each suggested question that takes its own fact for granted (`presupposedIn`), with the line for the model; the words quoted are the question's. */
function presupposedFindings(s: Scenario): Finding[] {
  const told = `${s.title}\n${s.ask.name}\n${s.ask.role}\n${s.ask.text}\n${s.brief}`;
  return s.suggestions.flatMap((g, i) => {
    const f = s.facts.find((x) => x.id === g.fact);
    const words = f === undefined || !PRESUPPOSED_WORDS.has(f.word) ? [] : presupposedIn(g.text, f.text, told, s.ask.name);
    if (f === undefined || words.length === 0) return [];
    const head = `assumes something only the ${f.word} fact tells`;
    const tail = `; ${ASK_FOR_IT}; ${ASSUME_NOT}`;
    const room = Math.min(QUOTE_MAX, TOLD_LINE_MAX - `- the ${f.word} fact's question: `.length - `${head} (`.length - `)${tail}`.length);
    const said = wordsAsWritten(g.text, words, room);
    return [found(`suggestions.${i}.text`, `takes for granted "${words.join('", "')}", which only the ${f.word} fact tells; ${ASK_FOR_IT}`, `${head}${quoted(said)}${tail}`)];
  });
}


/**
 * A written scenario with what each point and the good points rely on (`reliedOn`): a point's notices (label and text) and its reveal,
 * and the good points together; and each notice by itself, its label and text (paid run 3, finding 1: a notice whose facts the learner
 * lacks is not counted against them). A notice's facts are among its point's, since its texts are among the point's. Set once the
 * scenario is whole, so it reads the texts as they are kept.
 */
export function withRelied(s: Scenario): Scenario {
  return {
    ...s,
    points: s.points.map((p) => ({
      ...p,
      notices: p.notices.map((n) => ({ ...n, relies: reliedOn([n.label, n.text], s) })),
      relies: reliedOn([...p.notices.flatMap((n) => [n.label, n.text]), p.reveal], s),
    })),
    advise: { ...s.advise, relies: reliedOn(s.advise.good_points, s) },
  };
}

function situationRules(s: Scenario, line: string | null, decides: Decides = { when: null, byFact: false, shown: [] }): Finding[] {
  const out = stringRules(situationStrings(s));
  // A suggested question takes nothing for granted that only its own fact tells (Task 20).
  out.push(...presupposedFindings(s));
  // No text the learner reads refers to an earlier scenario, on any plan (a writer can say it on any); and a fact's gloss, which the
  // learner reads once the fact is found, is said to the learner and does not speak about them.
  for (const [path, value] of situationStrings(s)) {
    if (EARLIER_SITUATION_PATHS.test(path) && SPEAKS_OF_EARLIER.test(value)) out.push(found(path, SPEAKS_OF_EARLIER_SAYS, SPEAKS_OF_EARLIER_SAYS));
    if (/^facts\.\d+\.why$/.test(path) && SPEAKS_OF_LEARNER.test(value)) out.push(found(path, SPEAKS_OF_LEARNER_SAYS, SPEAKS_OF_LEARNER_SAYS));
  }
  // The company's name, where the reply gave one, stands in the brief exactly as written (as whole words, in the same case): the
  // scenario records it for a look-alike to keep.
  if (s.company !== undefined && !standsIn(s.company, s.brief)) {
    out.push(found('company', `"${s.company}" does not stand in the brief as written`, 'is not in the brief as written; write "company" exactly as the brief names the company, word for word, with an ending such as "Inc." only if the brief has it'));
  }
  // A look-alike keeps the earlier scenario's company and other side, exactly (fixed strings after the usual tidying, no fuzzy match):
  // the brief holds both, as the reply's names and as the earlier text wrote them. The colleague is the earlier scenario's by the code.
  if (decides.cast) {
    const { company, otherSide } = decides.cast;
    if (tidy(s.company ?? '') !== company) {
      out.push(found('company', `is "${s.company ?? ''}"; the earlier situation's company is "${company}"`, `is not the earlier situation's company; this is the same matter, so write "${company}" exactly as the earlier text does, here and in the brief`));
    }
    if (tidy(s.other_side ?? '') !== otherSide) {
      out.push(found('counterparty', `is not "${otherSide}", the earlier situation's other side, standing in the brief`, `is not the earlier situation's other side; this is the same matter, so write "${otherSide}" exactly as the earlier text does, here and in the brief`));
    }
  }
  // What the earlier scenario's own text holds, as runs: a look-alike's reply may repeat those, and nothing else it was given.
  const earlierRuns = (n: number) => new Set((decides.cast?.texts ?? []).flatMap((t) => [...runsOf(t, n)]));
  const changed = s.variant.changed_fact.trim();
  // Under 20 characters covers a bare question word ("how", "why"); no sentence stating a fact is that short.
  if (changed.length < CHANGED_FACT_MIN) {
    out.push({ path: 'variant.changed_fact', problem: `variant.changed_fact: "${changed}" is not a sentence stating the new fact`, says: 'is not a sentence stating the new fact' });
  }
  // The brief is about the colleague the code chose: it may name nobody, but it never names another of the code's
  // colleagues, by first name (as a word, any case) or by role (its words in order, any case).
  const brief = sequence(s.brief);
  const holds = (x: string) => tokens(x).length > 0 && brief.includes(sequence(x));
  const others = [...COLLEAGUE_NAMES.filter((n) => n !== s.ask.name), ...COLLEAGUE_ROLES.filter((r) => r !== s.ask.role)].filter(holds);
  if (others.length > 0) {
    const says = `uses a name or a role that the app keeps for colleagues; give that person another name or role, and keep ${s.ask.name}, the ${s.ask.role}, as the one who asks`;
    out.push(found('brief', `names a different colleague (${others.join(', ')}); the colleague who asks is ${s.ask.name}, the ${s.ask.role}`, says));
  }
  // The brief and the ask end at the end of a sentence: a reply cut at its cap stops mid-sentence (seen once at 900 characters, once at
  // 440). A message may sign off after its last sentence with the colleague's own first name ("Thanks, Jonas"), and that ask is not refused.
  for (const [path, value] of [['brief', s.brief], ['ask.text', s.ask.text]] as const) {
    if (!SENTENCE_END.test(value.trim()) && !(path === 'ask.text' && signsOff(value.trim(), s.ask.name))) out.push(found(path, UNFINISHED_SAYS, UNFINISHED_SAYS));
  }
  // The brief and the ask describe; they never tell the learner what to do, and never state a fact the learner is to find out.
  for (const [path, value] of [['brief', s.brief], ['ask.text', s.ask.text]] as const) {
    // "wrong" and "incorrect" are found by stringRules too; each problem is kept once.
    out.push(...briefOnItsFace(value, path));
    s.facts.forEach((f) => {
      if (tokens(f.text).length > 0 && sequence(value).includes(sequence(f.text))) {
        out.push(found(path, `states the ${f.word} fact in full ("${f.text.trim()}"); a fact is something the learner finds out`, `states the ${f.word} fact in full; a fact is something the learner finds out`));
      }
    });
  }
  // The ask and the brief show the situation the anchor's trigger line describes; they do not say it in its words. A
  // run of six words shared with the line given is an echo. A paraphrase of the line, and a role in it that collides
  // with the side the plan gave the learner's company, were each seen once in six real replies and cannot be checked here.
  // The words of the "do less" statement the situation was built on are held to the same rule, less any run that stands in a
  // sentence of the context the prompt told the brief to show.
  const showable = new Set(decides.shown.flatMap((x) => [...runsOf(x, ECHO_RUN)]));
  const statementRuns = decides.when === null ? [] : [new Set([...runsOf(decides.when, ECHO_RUN)].filter((r) => !showable.has(r)))];
  const earlierEcho = earlierRuns(ECHO_RUN);
  for (const given of [...(line === null ? [] : [runsOf(line, ECHO_RUN)]), ...statementRuns]) {
    for (const [path, value] of [['ask.text', s.ask.text], ['brief', s.brief]] as const) {
      const run = [...runsOf(value, ECHO_RUN)].find((r) => given.has(r) && !earlierEcho.has(r));
      if (run) {
        out.push(found(
          path,
          `repeats the description it was given ("${run}"); show the situation, do not describe it in those words`,
          'repeats the description it was given; show the situation, do not describe it in those words',
        ));
      }
    }
  }
  // The call the writer was told is left to the learner: the brief and the message do not state it, in its words (the same run, held
  // the same way, less a run that stands in a sentence the prompt told the brief to show). This catches only the call's OWN words: a
  // call stated in other words is not seen by the device (a reader counts those), and a call of fewer than six words forms no run to
  // share, so it is never refused (the run length is not lowered: a short common phrase would then refuse innocent briefs). Over the 60 kept scenarios with a "do less" point it
  // refused none.
  if (decides.call != null) {
    const call = new Set([...runsOf(decides.call, ECHO_RUN)].filter((r) => !showable.has(r)));
    for (const [path, value] of [['ask.text', s.ask.text], ['brief', s.brief]] as const) {
      const run = [...runsOf(value, ECHO_RUN)].find((r) => call.has(r) && !earlierEcho.has(r));
      if (run) out.push(found(path, `states the call ("${run}"); show the situation and leave the call to the learner`, CALL_STATED_SAYS));
    }
  }
  // Where a fact tells what decides the plan, the ask and the brief leave it to that fact: the fact the device marked as mattering
  // most (the one the app named, `decidingFact`) shares no five words in a row with either, counting a run that holds two content words.
  const deciding = decides.byFact ? s.facts.find((f) => f.matters === 'most') : undefined;
  if (deciding) {
    for (const [path, value] of [['ask.text', s.ask.text], ['brief', s.brief]] as const) {
      const run = toldIn(value, deciding.text, earlierRuns(FACT_RUN));
      if (run) {
        out.push(found(
          path,
          `shares ${FACT_RUN} words in a row with the ${deciding.word} fact ("${run}"), which alone tells what decides this situation`,
          `states part of the ${deciding.word} fact; that fact is something the learner finds out`,
        ));
      }
    }
  }
  // The ask is the colleague's own message: it does not begin with the colleague's first name or role (after a word
  // such as "our"), and does not report a message ("messaged:", "wrote:" and the like before a quotation mark).
  const ask = sequence(s.ask.text);
  const lead = tokens(s.ask.text)[0];
  const afterLead = lead && ROLE_LEAD.has(lead.key) ? ` ${ask.split(' ').slice(2).join(' ')}` : ask;
  const opensWith = (x: string) => tokens(x).length > 0 && (ask.startsWith(sequence(x)) || afterLead.startsWith(sequence(x)));
  if (opensWith(s.ask.name) || opensWith(s.ask.role) || NARRATES.test(s.ask.text)) {
    const says = "is told about, not spoken; write only the words of the colleague's message";
    out.push(found('ask.text', says, says));
  }
  // The ask and the brief name the same things: a name in the ask (the word rule of "relies on", dates aside) that the
  // brief, the facts and the colleague's own name and role never use, in any case or number, is a second name for something.
  // A run of capitalized words introduced by "their", "our", "a" and the like is a role or a common noun, not a name.
  const strays = strayNames(s.ask, s.brief, s.facts);
  for (const word of strays) {
    // A long name is cut inside the line, so the advice is never what the line cap cuts off.
    const shown = word.length > 20 ? `${word.slice(0, 20)}…` : word;
    const says = `names "${shown}", which the brief and the facts never mention; say in the brief what ${shown} is, or leave ${shown} out of the message`;
    out.push(found('ask.text', says, says));
  }
  out.push(...nameWrittenTwoWays(s));
  // These read only the situation, so they are built from it whatever points it has.
  tryPrompt(out, 'facts', 'fact-matching', () => matchFactPrompt(s, 'x'.repeat(MAX_QUESTION_CHARS)));
  tryPrompt(out, 'advise', 'draft note', () => draftNotePrompt(s, LONGEST_ANSWER, s.facts));
  tryPrompt(out, 'variant', 'changed-fact', () => variantPrompt(s, LONGEST_ANSWER));
  return out;
}

/**
 * The names an ask uses that the brief, the facts and the colleague's own name and role never do (each once, as written): the stray
 * names of the situation rule. Compared by parts and forms (`holdOf`), as the point rule's words are; a word that opens a quotation, or
 * a contraction, is no name.
 */
export function strayNames(askOf: { name: string; role: string; text: string }, brief: string, facts: readonly { text: string; why: string }[]): string[] {
  const s = { ask: askOf, brief, facts };
  // A word written in lower case in the ask itself ("please") is an ordinary word whatever its case where it opens a message.
  const mentioned = strayHold(s.ask, s.brief, s.facts);
  const stop = new Set(ORDINARY_CAPITALS.map((w) => w.toLowerCase()));
  const askTokens = tokens(s.ask.text);
  const roles = introducedRuns(askTokens);
  const joined = (t: Token | undefined) => t !== undefined && /^\s+$/.test(t.gap);
  const ordinary = new Set([...stop, ...ORDINARY_IN_AN_ASK.map((w) => w.toLowerCase())]);
  const isOrdinary = (t: Token) => sameWord(t.key, ordinary) || DATE_WORDS.has(t.key);
  const isTail = (t: Token) => STANDARD_TAILS.has(t.key);
  const isAnchor = (t: Token) => isStandard(t.word) || (t.word.length >= 2 && t.word === t.word.toUpperCase() && /\p{L}/u.test(t.word));
  // A word of a run joined by white space: capitalized, or a number.
  const inRun = (t: Token) => capitalized(t) || /^\d+$/.test(t.word);
  /** The tokens of the run of capitalized words and numbers that token `i` stands in. */
  const runAt = (i: number) => {
    let a = i;
    let b = i;
    while (a > 0 && joined(askTokens[a]) && inRun(askTokens[a - 1])) a--;
    while (b + 1 < askTokens.length && joined(askTokens[b + 1]) && inRun(askTokens[b + 1])) b++;
    return askTokens.slice(a, b + 1);
  };
  // A standard stands alone: a capitalized word beside it (not the first of its sentence) that is not an ordinary word, a tail or a standard makes the run a name ("Star Freight").
  const standsAlone = (i: number) => {
    const beside = [joined(askTokens[i]) ? askTokens[i - 1] : undefined, joined(askTokens[i + 1]) ? askTokens[i + 1] : undefined];
    return beside.every((n) => n === undefined || n.first || !capitalized(n) || isStandard(n.word) || isOrdinary(n) || isTail(n));
  };
  const inPlace = placesIn(askTokens);
  const strays = askTokens
    .filter((t, i) => isNamed(t, false) && !roles.has(i) && !inPlace.has(i) && !(isStandard(t.word) && standsAlone(i)) && !(isTail(t) && runAt(i).some(isAnchor)))
    .filter((t) => t.word !== t.word.toUpperCase() && !isOrdinary(t) && !opensQuotation(t, s.ask.text) && !holdsWord(t.word, mentioned))
    .map((w) => w.word);
  return [...new Set(strays)];
}

/** Every word of the card text a point prompt carries for this point. */
export function cardWords(card: HabitCard | null, target: string, less = false): Set<string> {
  if (!card) return new Set();
  const criterion = card.criteria.find((c) => c.id === target);
  // A "do less" point's writer is shown neither the criterion's statement nor its nudge and steps: the habit's name and line, and the card's stems as any point is.
  return wordsOf([
    card.name, card.one_line, ...shownStems(card),
    ...(criterion && !less ? [criterion.statement, criterion.nudge, ...criterion.smaller_steps] : []),
  ].join('\n'));
}

/** The loader's sentence about a label of point i, in plain words for the model and on the label it names. */
function loaderFinding(problem: string, p: Point, at: string): Finding {
  const label = new RegExp(`^${at.replace('.', '\\.')}: the label "(.*)" appears in (.*)$`).exec(problem);
  if (!label) return given(problem);
  const j = p.notices.findIndex((n) => n.label === label[1]);
  const says = label[2] === 'its question' ? 'appears in the question; a label never does' : 'appears in a line the mentor says later; a label never does';
  return { path: j >= 0 ? `${at}.notices.${j}.label` : at, problem, says };
}

// The longest reveal a "do less" point's reply may hold, defined in less-point (an import-free module) and exported here as before.
export { LESS_REVEAL_MAX };
/** What the device tells the model of a "do less" point's question that hints at the call: quoting nothing of the reply. */
export const TIPS_SAYS = "hints at how far to take the point; ask the habit's question and leave that to the learner";

/**
 * The rules of a point where less than the whole habit is the call: its three notices (the call, the reason, and the third its
 * kind names), a reveal that is only the reason here (at most 300 characters, never the app's own lead), and a question that
 * does not hint at how far to take the point (`TIPS_THE_CALL`). Each line to the model quotes nothing of the reply.
 */
function lessRules(p: Point, at: string): Finding[] {
  const out: Finding[] = [];
  if (p.notices.length < 3) out.push(found(`${at}.notices.2`, 'is missing; a point where less is the call has three notices', 'is missing; on this point "third" is required'));
  const reveal = p.reveal.trim();
  if (reveal.length > LESS_REVEAL_MAX) {
    out.push(found(`${at}.reveal`, `is ${reveal.length} characters; on a point where less is the call it is at most ${LESS_REVEAL_MAX}`, `is longer than ${LESS_REVEAL_MAX} characters; on this point it is the reason in this context, in one or two sentences`));
  }
  if (reveal.toLowerCase().includes(LEAD_OPENING.toLowerCase())) {
    out.push(found(`${at}.reveal`, `holds the opening of the app's own lead ("${LEAD_OPENING}")`, "holds the words the app's own opening sentence uses; write only the reason in this context, and the app adds the rest"));
  }
  const tip = tipIn(p.question);
  if (tip !== null) out.push(found(`${at}.question`, `hints at how far to take the point ("${tip}")`, TIPS_SAYS));
  // The first notice is the call, said about this situation: not the statement's own words alone (its "when", what is still done and
  // what is done instead, together), at every level.
  const d = p.depth!;
  // `statesTheCall` is not called here: measured over the kept "do less" questions on record it refused 7 of 355, of which 5 by reading
  // were wrong (they ask the habit's own question in the words the statement also uses), so it is left off pending the designer's ruling (Task 53).
  const statement = [d.when, 'does' in d ? d.does : undefined, 'insteadSays' in d ? d.insteadSays : undefined].filter((x): x is string => x !== undefined).join(' ');
  if (p.notices.length > 0 && ownWordsOnly(p.notices[0].text, statement)) {
    out.push(found(`${at}.notices.0.text`, "is the statement's own words alone; the first notice is the call as a sentence about this situation", KEY_NOTICE_COPY_SAYS));
  }
  return out;
}

/** A key notice that shares a run of FACT_RUN words with a fact the situation marks as not mattering: the fact's word and the run. */
export interface NotMattering { fact: string; run: string }

/** What point i's key notice rests on among the facts marked as not mattering (R-BI: recorded on the attempt, never a refusal). */
function restsOnNotMattering(s: Scenario, i: number): NotMattering[] {
  const keyNotice = s.points[i].notices[0];
  if (!keyNotice) return [];
  const keyRuns = runsOf(keyNotice.text, FACT_RUN);
  return s.facts.filter((x) => x.matters === 'no').flatMap((f) => {
    const run = [...runsOf(f.text, FACT_RUN)].find((r) => keyRuns.has(r));
    return run ? [{ fact: f.word, run }] : [];
  });
}

/** The rules for point i of an assembled scenario, against the points before it. */
function pointRules(s: Scenario, i: number, content: Content, pointedBack: string | null = null): Finding[] {
  const out: Finding[] = [];
  const p = s.points[i];
  const at = `points.${i}`;
  let card: HabitCard | null = null;
  try {
    card = content.habit(p.habit);
  } catch {
    // the loader's check reports it
  }

  // What the loader says about this point: a label in its question, nudge or smaller steps; an unknown habit or target.
  // This holds on every kind of point: the loader refuses such a label for every point, when a scenario is written and when one is loaded.
  out.push(...content.check(s).map((x) => checkProblem(s.id, x)).filter((x) => x.startsWith(`${at}:`) || x.startsWith(`${at}.`)).map((x) => loaderFinding(x, p, at)));
  // A point where less than the whole habit is the call: its own rules, beside every rule a point has.
  if (p.depth !== undefined) out.push(...lessRules(p, at));

  out.push(...stringRules(pointStrings(p, i)));
  p.notices.forEach((n, j) => {
    const label = n.label.trim();
    const path = `${at}.notices.${j}.label`;
    if (label.endsWith('?')) out.push(found(path, 'a label is what the learner did, never a question', 'is a question; a label is what the learner did'));
    // A stub ("Saw that", "Identified…") is not a label: a label is a complete phrase naming what the learner noticed or did.
    if (/(…|\.\.\.)$/u.test(label)) out.push(found(path, `"${label}" ends with an ellipsis; a label is a complete phrase`, 'ends with an ellipsis; a label is a complete phrase'));
    if (tokens(label).length < LABEL_WORDS_MIN) {
      out.push(found(path, `"${label}" is under ${LABEL_WORDS_MIN} words; a label names what the learner noticed or did`, `is under ${LABEL_WORDS_MIN} words; a label is a complete phrase naming what the learner noticed or did`));
    }
  });
  const q = `${at}.question`;
  const premiseSays = card !== null && shownStems(card).length > 0 ? PREMISE_SAYS : PREMISE_SAYS_PLAIN;
  out.push(...questionOnItsFace(p.question, q, premiseSays));
  // A lead-in with the question: one sentence that tells nothing stays; one that tells, or two or more, is refused, each
  // with its own line, never the premise rule's (the device first keeps the question's own sentence alone when it stands on
  // its own: generate.ts repairFor). The lines differ, so a repaired attempt's `failed` tells a lead-in trim from a premise trim.
  // Where the question that would remain points back to something only the sentence before it says, the device cannot trim that sentence off
  // (`lastSentenceTaken`), and telling the model to leave the sentence out would bring the same question back: the line says so instead (Task 59).
  const context = `${s.ask.text}\n${s.brief}`;
  const back = leadInOf(p.question).leadIn.length > 0 ? pointingBack(leadInOf(p.question).question, context) : null;
  const leadLine = (said: string | null): string | null => (back === null ? said : pointsBackSays(back));
  if (!leadInStays(p.question, s)) {
    const n = leadInOf(p.question).leadIn.length;
    const tells = leadInTells(p.question, s);
    if (n > 1) out.push(found(q, `holds ${n} sentences besides the question`, leadLine(LEAD_IN_MANY_SAYS)));
    else {
      // Words too long to quote (the first does not fit the room) give the plain line, with no quote: a cut inside a word would be worse.
      const said = wordsAsWritten(p.question, tells, quoteRoom(`${LEAD_IN_TELLS_HEAD} (`.length + `); ${LEAD_IN_TELLS_TAIL}`.length));
      out.push(found(q, `holds a sentence besides the question that tells what only a fact holds ("${tells.join('", "')}")`, leadLine(said.length === 0 ? LEAD_IN_TELLS_SAYS : `${LEAD_IN_TELLS_HEAD}${quoted(said)}; ${LEAD_IN_TELLS_TAIL}`)));
    }
  } else if (pointedBack !== null && leadInOf(p.question).leadIn.length === 0) {
    // A re-ask that followed that line: the sentence is gone and the question still points back, with the SAME words, to what it said.
    // Other pointing words are another question's own matter and are not read here (a first reply is never read for this form).
    const squash = (s: string) => s.toLowerCase().replace(/\s+/g, ' ');
    const words = pointingBack(p.question, context);
    if (words !== null && squash(p.question).includes(squash(pointedBack))) out.push(found(q, POINTS_BACK_ALONE(pointedBack), pointsBackSays(pointedBack)));
  }
  p.notices.forEach((n, j) => {
    const says = 'is about the learner; a notice states the specific in this situation';
    if (ABOUT_LEARNER.test(n.text)) out.push(found(`${at}.notices.${j}.text`, says, says));
  });
  // The reveal, the notices and the labels are the mentor's own voice: none speaks about the mentor.
  for (const [path, value] of pointStrings(p, i).filter(([path]) => path !== q)) {
    const says = "speaks about the mentor; this is the mentor's own text";
    if (ABOUT_MENTOR.test(value)) out.push(found(path, says, says));
    // The same voice speaks to the learner, never about them.
    // A notice's text that the older rule above already refuses as being about the learner is not refused twice.
    if (SPEAKS_OF_LEARNER.test(value) && !(/\.notices\.\d+\.text$/.test(path) && ABOUT_LEARNER.test(value))) out.push(found(path, SPEAKS_OF_LEARNER_SAYS, SPEAKS_OF_LEARNER_SAYS));
  }
  // No text of a point refers to an earlier scenario: the question too, which the device's own first question of a look-alike is exempt
  // from where it is the device's (`deviceQuestionExempt`).
  for (const [path, value] of pointStrings(p, i)) {
    if (SPEAKS_OF_EARLIER.test(value)) out.push(found(path, SPEAKS_OF_EARLIER_SAYS, SPEAKS_OF_EARLIER_SAYS));
  }

  // The question names its answer: a name in the question and the key notice that the ask, brief and title do not give
  // in any case or number.
  const outside = wordsOf(`${s.ask.name}\n${s.ask.role}\n${s.ask.text}\n${s.brief}\n${s.title}`);
  const key = p.notices[0] ? wordsOf(`${p.notices[0].text}\n${p.notices[0].label}`) : new Set<string>();
  const named = [...new Set(namedWords(p.question).map((w) => w.key))].filter((w) => key.has(w) && !sameWord(w, outside));
  if (named.length > 0) {
    // What kind of word it is, never the reply's word itself; a date by its name from the code's own list.
    const dates = named.filter((w) => DATE_WORDS.has(w)).map(dateName);
    const kinds = [
      ...(dates.length > 0 ? [`a date that the first notice names (${dates.join(', ')})`] : []),
      ...(named.length > dates.length ? ['a person, team, company or product that the first notice names'] : []),
    ];
    out.push(found(
      q,
      `names its own answer ("${named.join('", "')}" in the key notice, not in the ask, the brief or the title)`,
      `names ${kinds.join(', and ')}, which the ask, the brief and the title do not give; the learner has to find it`,
    ));
  }

  // The question hands over a fact: a run of words it shares with a fact that the ask and the brief do not hold.
  const given = new Set([...runsOf(s.ask.text, FACT_RUN), ...runsOf(s.brief, FACT_RUN)]);
  const asked = runsOf(p.question, FACT_RUN);
  for (const f of s.facts) {
    const run = [...runsOf(f.text, FACT_RUN)].find((r) => asked.has(r) && !given.has(r));
    if (run) {
      // The words told are the question's own, as the reply wrote them (never the fact's text).
      const words = runAsWritten(p.question, run, quoteRoom(`tells the learner the ${f.word} fact (`.length + `); ${ASK_FOR_IT}; ${LEAVE_OUT}`.length));
      out.push(found(
        q,
        `tells the learner the ${f.word} fact ("${run}"); the learner has to ask for it`,
        words === null ? `tells the learner the ${f.word} fact; the learner has to ask for it` : `tells the learner the ${f.word} fact ("${words}"); the learner has to ask for it; ${LEAVE_OUT}`,
      ));
    }
  }

  // The question hands over part of a fact: a word the question itself capitalizes (by the word rule of "relies on": a
  // name, a month or a weekday) that is one of the fact's own distinctive words, or a figure of the question (two digits
  // or more, or with "$", "%" or a decimal point; compared whole, "30-day" with "30-day", and with "30 days" by ruling
  // T5-p) that the fact holds, when the ask, the brief and the title hold neither. It does not catch a reworded handover whose fact holds no figure, name or date.
  const toldWords = wordsOf(`${s.ask.name}\n${s.ask.role}\n${s.ask.text}\n${s.brief}\n${s.title}`);
  const toldFigures = figuresWithCompounds(`${s.ask.text}\n${s.brief}\n${s.title}`);
  const questionWords = [...new Set(distinctiveWords(p.question))];
  const questionFigures = figuresOf(p.question, true);
  for (const f of s.facts) {
    const factWords = new Set(distinctiveWords(f.text));
    const words = questionWords.filter((w) => sameWord(w, factWords) && !sameWord(w, toldWords));
    const numbers = [...questionFigures].filter((n) => figuresWithCompounds(f.text).has(n) && !toldFigures.has(n));
    const parts = [...words, ...numbers];
    if (parts.length > 0) {
      const said = wordsAsWritten(p.question, parts, quoteRoom(`tells the learner part of the ${f.word} fact (`.length + `); ${ASK_FOR_IT}; ${LEAVE_OUT}`.length));
      out.push(found(
        q,
        `tells the learner part of the ${f.word} fact ("${parts.join('", "')}"); the learner has to ask for it`,
        `tells the learner part of the ${f.word} fact${quoted(said)}; the learner has to ask for it${said.length === 0 ? '' : `; ${LEAVE_OUT}`}`,
      ));
    }
  }

  // The question is one of the mentor's later lines: a run of words it shares with the nudge or a smaller step. A run
  // that a stem the prompt showed also holds is not: the model was told to shape its question from the stems.
  const criterion = card?.criteria.find((c) => c.id === p.target);
  // Not on a "do less" point: the mentor never says those lines there.
  if (card && criterion && p.depth === undefined) {
    const questionRuns = runsOf(p.question, MENTOR_RUN);
    const stemRuns = new Set(shownStems(card).flatMap((stem) => [...runsOf(stem, MENTOR_RUN)]));
    for (const line of [criterion.nudge, ...criterion.smaller_steps]) {
      const run = [...runsOf(line, MENTOR_RUN)].find((r) => questionRuns.has(r) && !stemRuns.has(r));
      if (run) {
        out.push(found(q, `repeats a line the mentor says later ("${run}")`, 'repeats a line the mentor says later if the learner misses it; ask in your own words'));
        break;
      }
    }
  }

  // A key specific that rests on a fact the situation marks as not mattering here is not refused (R-BI): `restsOnNotMattering` finds it
  // and the attempt records it (`pointNotMattering`).

  // The point relies on a person, team, company, product or date the situation does not contain.
  // Compared by their parts and forms (`holdOf`): a hyphenated word by its parts, a plural or an "-ed" or "-ing" form as the word, the
  // demonym of a place held as the place, the initials of capitalized held words, an ordinary word (written in lower case in these texts) as no name.
  const situationHold = holdOf(
    [
      s.title, s.ask.name, s.ask.role, s.ask.text, s.brief,
      ...s.facts.flatMap((f) => [f.text, f.why, f.who_knows]),
      ...s.suggestions.map((g) => g.text),
      s.variant.changed_fact,
    ],
  );
  // What the point prompt itself showed the model is not something it brought in.
  const shown = new Set([...[...ORDINARY_CAPITALS, ...PROMPT_WORDS].map((w) => w.toLowerCase()), ...cardWords(card, p.target, p.depth !== undefined)]);
  for (const [path, value] of pointStrings(p, i)) {
    for (const { word, key: k } of namesNotHeld(path, value, situationHold, shown)) {
      // What kind of word it is, never the reply's word itself; a date by its name from the code's own list.
      const says = DATE_WORDS.has(k)
        ? `relies on a date the situation does not mention: ${dateName(k)}`
        : 'relies on a person, team, company or product the situation does not mention';
      out.push(found(path, `relies on "${word}", which the situation does not mention`, says));
    }
  }

  // Repeats: a notice equal to one before it, on this point or an earlier one; a notice that copies a fact; a question asked before.
  // One observation is credited once: a label that repeats a label on an earlier point (labelsRepeat). A key notice is its
  // habit's own idea, so two key notices are never compared; a specific is compared with every earlier label.
  const credits = (n: Scenario['points'][number]['notices'][number], j: number) => s.points.slice(0, i).flatMap((e, k) => e.notices.flatMap((m, jm) =>
    (j === 0 && jm === 0) || !labelsRepeat(m.label, n.label) ? [] : [{ m, k }]));
  const before: string[] = s.points.slice(0, i).flatMap((q) => q.notices.flatMap((n) => [same(n.label), same(n.text)]));
  const facts = s.facts.map((f) => sameFact(f.text));
  p.notices.forEach((n, j) => {
    const seen = [...before, ...p.notices.slice(0, j).flatMap((m) => [same(m.label), same(m.text)])];
    const again = 'repeats a notice written before it';
    // A label equal to an earlier point's label that the repeat rule below names is told once, by that rule, which names
    // it; the older line still catches a label equal to one on this point, or one the repeat rule never compares (two key notices).
    const named = credits(n, j).some(({ m }) => same(m.label) === same(n.label));
    const own = p.notices.slice(0, j).some((m) => same(m.label) === same(n.label));
    if (seen.includes(same(n.label)) && (!named || own)) out.push(found(`${at}.notices.${j}.label`, again, again));
    if (seen.includes(same(n.text))) out.push(found(`${at}.notices.${j}.text`, again, again));
    const copies = 'copies a fact; a notice states the idea the habit calls for';
    if (facts.includes(sameFact(n.text))) out.push(found(`${at}.notices.${j}.text`, copies, copies));
  });
  // The finding is about the whole notice: a new label over the same text would be the same observation again (ruling R-1).
  // The developer's line names the label it compared; the model's names the notice.
  p.notices.forEach((n, j) => credits(n, j).forEach(({ m, k }) => out.push({
    path: `${at}.notices.${j}`,
    problem: `${at}.notices.${j}.label: repeats "${m.label}", a label of point ${k + 1}; one observation is credited once`,
    says: repeatSays(m.label),
  })));
  if (s.points.slice(0, i).some((x) => same(x.question) === same(p.question))) {
    const says = "repeats an earlier point's question";
    out.push(found(q, says, says));
  }

  // Every session prompt for this point fits.
  if (card) {
    const c = card;
    const quote = 'x'.repeat(300);
    const ending = (Object.keys(ENDING_FOR_MODEL) as Ending[]).reduce((a, b) => (ENDING_FOR_MODEL[b].length > ENDING_FOR_MODEL[a].length ? b : a));
    // Where the point part is over its room, the longest text that counts towards it is named, with a target (`shortenReading`), for the model;
    // the problem keeps its words. The part is over by more in one of the two readings (the marks differ), and the greater overflow sets the target.
    const refused = [true, false].map((v) => thrownBy(() => readAnswerPrompt(s, c, p, LONGEST_ANSWER, [], p.notices.map(() => v))));
    const overs = refused.flatMap((e) => {
      const m = e instanceof BudgetError ? POINT_PART_OVER.exec(e.message) : null;
      return m ? [Number(m[1]) - Number(m[2])] : [];
    });
    // The refusal for no room for the entry for doing none of it is told the same way, from the overflow that makes room for the entry. Where both
    // fire, every finding carries the one line, from the larger overflow (the stricter target): one text, one line.
    const noRoom = p.depth !== undefined && keepsSomething(p.depth) && !hasNothingEntry(s, c, p);
    const allOvers = noRoom ? [...overs, nothingEntryOverflow(s, c, p)] : overs;
    const told = allOvers.length > 0 ? shortenReading(p, at, Math.max(...allOvers)) : null;
    for (const e of refused) {
      if (e === null) continue;
      const problem = `the reading prompt ${e instanceof BudgetError ? `does not fit: ${e.message}` : `could not be built: ${why(e)}`}`;
      const isPoint = e instanceof BudgetError && POINT_PART_OVER.test(e.message);
      out.push({ ...found(at, problem, isPoint && told ? told.says : null), ...(isPoint && told ? { field: told.field } : {}) });
    }
    // A reader leaves the entry for doing none of it out where the point part has no room for it (a point stored earlier); a point
    // written now that keeps something is held to having the room, so the rule can fire on it.
    if (noRoom) {
      out.push({ ...found(at, 'the reading prompt does not fit: the point part has no room for the entry for doing none of it', told?.says ?? null), ...(told ? { field: told.field } : {}) });
    }
    tryPrompt(out, at, 'acknowledgement', () => acknowledgePrompt(c, quote, LONGEST_ANSWER));
    tryPrompt(out, at, 'acknowledgement', () => acknowledgePrompt(c, quote, LONGEST_ANSWER, undefined, { rung: 'novice', ending }));
  }
  return once(out);
}

/** Each problem once, in the order first found. */
function once(list: Finding[]): Finding[] {
  const seen = new Set<string>();
  return list.filter((f) => !seen.has(f.problem) && (seen.add(f.problem), true));
}

/**
 * A look-alike that keeps its earlier scenario's cast and changed nothing where it was to: the text that tells the new circumstance is the
 * earlier scenario's, word for word after the usual tidying. Where a fact tells it (`situationPath` 'fact'), the named fact's text against the
 * earlier scenario's fact of the same question word; where the brief tells it, the brief against the earlier brief. Equality is all it
 * tests: a text that differs by one word passes, and whether it still tells the earlier circumstance the device cannot say. Nothing on a
 * plan that keeps no cast.
 */
function unchangedFindings(situation: Situation, plan: GeneratePlan, content: Pick<Content, 'scenario'>): Finding[] {
  const cast = castOf(plan, content);
  if (cast === null || plan.flip === undefined) return [];
  const path = situationPath(plan);
  const turned = (CONTEXT_SAYS[plan.flip.dimension] as Record<string, string>)[plan.flip.to];
  if (path === 'fact') {
    const word = decidingFact(plan);
    const was = word === null ? undefined : cast.earlier.facts.find((f) => f.id === `f-${word}`);
    if (word === null || was === undefined || tidy(situation.facts[word].text) !== tidy(was.text)) return [];
    return [found(`facts.${WORDS.indexOf(word)}.text`, `the named ${word} fact is the earlier one unchanged`, `the "${word}" fact is the earlier one unchanged; it now tells what is different: ${turned}`)];
  }
  if (path === 'brief' && tidy(situation.brief) === tidy(cast.earlier.brief)) {
    return [found('brief', 'the brief is the earlier one unchanged', `the brief is the earlier one unchanged; it now tells what is different: ${turned}`)];
  }
  return [];
}

/**
 * What the device finds in this situation, each with what to tell the model; empty when it may be kept.
 * `id`: the scenario's id, which picks the anchor's trigger line the situation prompt gave. `gave`: how the earlier text of a look-alike
 * gave way in that prompt (`decidesOf`); none where it is not known, and the facts' questions are then not excused.
 */
export function situationFindings(situation: Situation, plan: GeneratePlan, content: Content, id: string, gave: { questions: boolean } | null = null): Finding[] {
  try {
    const s = assembleScenario(situation, [], plan, 'situation-check', 'check');
    // Where the app named the fact that tells what decides the plan, the reply is held to marking it as mattering: a boolean, never the
    // fact's text. (The device sets it as the one that matters most whatever the reply said, so the reply's own mark is read here.)
    const named = decidingFact(plan);
    const unmarked = named !== null && situation.facts[named].matters === false
      ? [found(`facts.${WORDS.indexOf(named)}.matters`, `the named ${named} fact is marked as not mattering`, `the "${named}" fact is the one that matters most here; mark it as mattering and say why it matters`)]
      : [];
    // The same fact is held to saying the circumstance in this deal's terms: a text whose every content word is one of the statement's
    // own ("when") is the statement copied in. Only where the app named the fact and the plan has a statement (a flip alone has none).
    const when = statementWhen(plan, content);
    const copied = named !== null && when !== null && ownWordsOnly(situation.facts[named].text, when)
      ? [found(`facts.${WORDS.indexOf(named)}.text`, `the named ${named} fact is the statement's own words alone`, namedFactCopySays(named))]
      : [];
    // What the loader says of a scenario with no points yet: its topics and suggestions, which the code sets.
    return once([...content.check(s).map((x) => given(checkProblem(s.id, x))), ...situationRules(s, anchorLine(plan, content, id), decidesOf(plan, content, gave)), ...unmarked, ...copied, ...unchangedFindings(situation, plan, content)]);
  } catch (e) {
    return [given(`(scenario): the situation could not be checked: ${why(e)}`)];
  }
}

/** Every reason this situation may not be kept, each led by the path it names; empty when it may be. `id` and `gave` as for situationFindings. */
export function situationProblems(situation: Situation, plan: GeneratePlan, content: Content, id: string, gave: { questions: boolean } | null = null): string[] {
  return situationFindings(situation, plan, content, id, gave).map((f) => f.problem);
}

/**
 * Every reason this point may not be kept, each led by `points.{n}`, where n is the index of its target in the plan (Task 60: the
 * points are written in an order that is not always the plan's, so a place among the points kept would name nothing); empty when it
 * may be. `plan` is the plan as given, `target` the index of this point's target in it, and `kept` the points kept so far with
 * the index of each one's target, in the order they were written. The point is checked against every point kept, whichever side of it
 * each is shown on, so a later-shown point already written is compared with it as an earlier one is; the targets still to be
 * written (`pending`, the plan's indexes; by default those after this one) are stood in for by this point, so the reading prompt lists the same habits as
 * it will in the whole scenario.
 */
export function pointProblems(a: PointCheck): string[] {
  return pointFindings(a).map((f) => f.problem);
}

type PointCheck = {
  point: WrittenPoint; target: number; situation: Situation; plan: GeneratePlan; content: Content;
  kept: { target: number; point: WrittenPoint }[];
  /** The plan's indexes of the targets not yet written and not given up, other than this one; default: those after it (the plan's own order). */
  pending?: readonly number[];
  /**
   * Set only on a re-ask of this point that follows a reply refused with `pointsBackSays` (Task 59), to the pointing words that line quoted: a
   * question with no sentence before it that still holds those words is refused with the same line. Never set on a first reply.
   */
  pointedBack?: string;
};

/**
 * The findings of a point with those on its question left out, when the point at `index` asks the device's own question (a
 * look-alike's first, `CONTRAST_QUESTION`): every rule on a question judges wording a model chose, and that line is the reviewed
 * one, which no model can change. Every other finding on the point stays (its notices, labels, reveal, and its structure).
 * `index` -1: none left out.
 */
export function deviceQuestionExempt(findings: Finding[], index: number): Finding[] {
  return index < 0 ? findings : findings.filter((f) => f.path !== `points.${index}.question`);
}

/** What the device finds in this point, each with what to tell the model; placed as pointProblems places it. */
export function pointFindings(a: PointCheck): Finding[] {
  // The checked scenario lists the points kept (in the plan's order), then this point, then a stand-in for each still to be written. This point's
  // place in it is `index`; every path and every number of a point in a finding is then put as the plan's index (`atTarget`).
  const kept = [...a.kept].sort((x, y) => x.target - y.target);
  const index = kept.length;
  try {
    const s = checkedScenario(a, kept);
    return once(pointRules(s, index, a.content, a.pointedBack)).map((f) => atTarget(f, index, a.target, kept.map((k) => k.target)));
  } catch (e) {
    return [given(`points.${a.target}: could not be checked: ${why(e)}`)];
  }
}

/** The scenario a point is checked in: the points kept, this point, then a stand-in for each still to be written. */
function checkedScenario(a: PointCheck, kept: PointCheck['kept']): Scenario {
  const rest = (a.pending ?? a.plan.targets.map((_, k) => k).filter((k) => k > a.target)).map((k) => a.plan.targets[k]);
  const placed: GeneratePlan = { ...a.plan, targets: [...kept.map((k) => a.plan.targets[k.target]), a.plan.targets[a.target], ...rest] };
  const points = [...kept.map((k) => k.point), a.point, ...rest.map(() => a.point)];
  return assembleScenario(a.situation, points, placed, 'point-check', 'check', a.content);
}

/**
 * What this point's key notice rests on among the facts the situation marks as not mattering (R-BI): not a refusal, so it is not among
 * `pointFindings`; the point step records it on the attempt (`restsOnNotMattering`). Empty when it finds nothing, and when the point could not be assembled.
 */
export function pointNotMattering(a: PointCheck): NotMattering[] {
  const kept = [...a.kept].sort((x, y) => x.target - y.target);
  try {
    return restsOnNotMattering(checkedScenario(a, kept), kept.length);
  } catch {
    return [];
  }
}

/**
 * A finding of a point checked at place `index` of the checked scenario, as the plan names it: `points.{index}` becomes `points.{target}`, and
 * "a label of point N" (N counting from 1, in the checked scenario) the plan's index of that point, counting from 1. Unchanged where the two agree.
 */
function atTarget(f: Finding, index: number, target: number, keptTargets: readonly number[]): Finding {
  const head = new RegExp(`^points\\.${index}(?=[.:]|$)`);
  const put = (text: string) => text.replace(head, `points.${target}`).replace(/, a label of point (\d+);/, (_m, n: string) => `, a label of point ${(keptTargets[Number(n) - 1] ?? Number(n) - 1) + 1};`);
  return { ...f, path: put(f.path), problem: put(f.problem), ...(f.field === undefined ? {} : { field: put(f.field) }) };
}

/**
 * Every reason this written scenario may not be kept, each a plain sentence led by the path it
 * names; empty when it may be. `plan` carries the targets actually written. Never throws for a bad scenario. `gave`: as for situationFindings.
 */
export function generatedProblems(s: Scenario, content: Content, plan: GeneratePlan, gave: { questions: boolean } | null = null): string[] {
  const out: string[] = [];
  // A look-alike's first point asks the device's own question: the reviewed line, character for character.
  const device = contrastPoint(plan);
  const guard = (what: string, run: () => void) => {
    try {
      run();
    } catch (e) {
      out.push(`(scenario): ${what} could not be checked: ${why(e)}`);
    }
  };

  // 1. The scenario's own schema.
  const parsed = ScenarioSchema.safeParse(s);
  if (!parsed.success) for (const i of parsed.error.issues) out.push(`${i.path.map(String).join('.') || '(scenario)'}: ${i.message}`);

  // 2. The loader's checks against the cards.
  guard('the loader', () => out.push(...content.check(s).map((p) => checkProblem(s.id, p))));

  // 3. What only the code sets.
  guard('the fields the code sets', () => {
    if (s.source !== 'generated') out.push(`source: is "${s.source}"; a written scenario is "generated"`);
    if (s.reviewed !== false) out.push('reviewed: a written scenario is never marked reviewed');
    s.points.forEach((p, i) => void (p.press !== undefined && out.push(`points.${i}.press: a written scenario has no press`)));
    if (s.sample !== undefined) out.push('sample: a written scenario has no sample');
  });

  // 4. The targets written, in order.
  guard('the plan', () => {
    if (s.points.length !== plan.targets.length) out.push(`points: ${s.points.length} points; the plan has ${plan.targets.length} targets`);
    s.points.forEach((p, i) => {
      const t = plan.targets[i];
      if (!t) return;
      if (p.habit !== t.habit) out.push(`points.${i}.habit: is ${p.habit}; the plan's target ${i + 1} is on ${t.habit}`);
      if (p.target !== t.criterion) out.push(`points.${i}.target: is ${p.target}; the plan's target ${i + 1} is ${t.criterion}`);
    });
  });

  // 5. The ask line. Checked on the whole only: the schema caps the ask's text at 440 and the code
  // sets a short name and role, so a reply checked at its step cannot reach this length. The session's
  // scenario slot cuts the ask line here, and a longer one would lose its end.
  guard('the ask line', () => {
    const askLine = `${s.ask.name} (${s.ask.role}) asks: ${s.ask.text}`;
    if (askLine.length > ASK_LINE_MAX) out.push(`ask: the ask line is ${askLine.length} characters; a session shows at most ${ASK_LINE_MAX}`);
  });

  // 6. The situation's rules, and 7. each point's, as the steps ran them.
  guard('the situation', () => out.push(...situationRules(s, anchorLine(plan, content, s.id), decidesOf(plan, content, gave)).map((f) => f.problem)));
  s.points?.forEach((_, i) => guard(`point ${i}`, () => out.push(...deviceQuestionExempt(pointRules(s, i, content), i === device ? i : -1).map((f) => f.problem))));
  guard("the device's question", () => {
    const q = s.points?.[device]?.question;
    if (q !== undefined && q !== CONTRAST_QUESTION) out.push(`points.${device}.question: is not the reviewed question a look-alike opens with`);
  });

  return [...new Set(out)];
}
