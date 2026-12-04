import { z } from 'zod';
import { QuestionWordSchema } from '@/content/schema';
import type { HabitCard, QuestionWord, Scenario } from '@/content/schema';
import { ORCHESTRATION } from '@/config/thresholds';
import type { Dimension, Flip } from '@/content/context-poles';
import type { DepthEntry, DepthProse } from '@/content/depth';
import type { Content } from '@/content/load';
import { CONTEXT_SAYS, sizingOf, turnedFor } from '@/engine/context';
import { flipOf } from '@/engine/less';
import { depthBlockOf } from '@/engine/less-point';
import { realNameIn } from '@/engine/names';
import type { GeneratePlan, Target } from '@/engine/picker';
import { COLLEAGUE_NAMES, COLLEAGUE_ROLES } from '@/engine/variety';
import { tidy } from '@/provider/reply-text';

/**
 * The shapes of the two replies a scenario is written from, and how the code makes a scenario of
 * them. Both the generator (engine/generate.ts) and the device's checks (engine/generate-checks.ts)
 * read from here, so neither imports the other.
 */

export const WORDS: readonly QuestionWord[] = ['who', 'what', 'when', 'where', 'why', 'how'];
/** The shortest changed fact that can be a sentence stating a fact. */
export const CHANGED_FACT_MIN = 20;

// Every length is capped, so a reply that would overfill a session's prompt fails the schema and is asked for again.
// The ask's text is capped so that the whole ask line, name and role with it, stays within the 600 a session shows.
/**
 * Text as it is checked and kept: no white space at either end, and each inner run of it one space. The same function the
 * provider reads a refused reply's lengths by (`readReply`), so the length a re-ask names is the length the schema checked.
 */
export { tidy };
// Tidied first, so the lengths are of what is kept, and a string of white space alone is empty.
const text = (max: number, min = 1) => z.string().overwrite(tidy).min(min).max(max);
const score = z.number().int().min(0).max(3);
/** The longest question a point reply may hold, as kept: a question the device puts in is held to it too. */
export const QUESTION_MAX = 300;
const NoticeReply = z.object({ label: text(80), text: text(300) });
/**
 * The text limits of a situation reply that are writing limits: the schema checks each, and the situation prompt's shape lines state
 * each (`SITUATION_ROLE`), both from here. (The two names have a technical maximum, `COUNTERPARTY_REPLY_MAX`, that is not stated.)
 */
export const SITUATION_LIMITS = {
  ask: 440, brief: 900, factQuestion: 200, factText: 300, factWhy: 300, whoKnows: 120, audience: 200, goodPoint: 200, changedFact: 300, variantWhy: 600,
} as const;
const L = SITUATION_LIMITS;
const FactReply = z.object({ question: text(L.factQuestion), text: text(L.factText), matters: z.boolean(), why: text(L.factWhy), who_knows: text(L.whoKnows) });

/**
 * The longest counterparty a reply may hold and still parse: a name that stands in the brief is never longer than the
 * brief. A missing, empty or unusable name is not refused (`titleFor` falls back); only one past this cannot parse.
 */
const COUNTERPARTY_REPLY_MAX = 900;

/**
 * What the situation call returns. The colleague who asks is chosen by the code, so the reply carries only their message.
 * The title is the device's (`titleFor`): the reply gives only the other side's name.
 */
export const SituationSchema = z.object({
  // The learner's company's name, in the place the prompt's shape shows it (before the other side's). Missing or not a string: empty,
  // and the situation is not asked for again; a name the brief does not hold is refused by the device's checks.
  company: z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().overwrite(tidy).max(COUNTERPARTY_REPLY_MAX)),
  // A missing name, or one that is not a string, is an empty name: the title falls back, and the situation is not asked for again.
  counterparty: z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().overwrite(tidy).max(COUNTERPARTY_REPLY_MAX)),
  sizing: z.object({ stakes: score, complexity: score, reversibility: score, time: score }),
  ask: z.object({ text: text(L.ask) }),
  brief: text(L.brief),
  facts: z.strictObject(Object.fromEntries(WORDS.map((w) => [w, FactReply])) as Record<QuestionWord, typeof FactReply>),
  most: QuestionWordSchema,
  advise: z.object({ audience: text(L.audience), good_points: z.array(text(L.goodPoint)).min(2).max(4) }),
  variant: z.object({ changed_fact: text(L.changedFact, CHANGED_FACT_MIN), still_holds: z.boolean(), why: text(L.variantWhy) }),
});
/**
 * What the situation call returns, on every plan. Where a fact tells what decides the plan (`situationPath` 'fact'), the app names
 * that fact (`decidingFact`) and tells the writer; the reply carries no word for it, and a key it adds anyway is not read.
 */
export type SituationReply = z.infer<typeof SituationSchema>;

/** The longest reveal a point reply may hold, as kept. */
export const REVEAL_MAX = 900;
/** What one point call returns. */
export const WrittenPointSchema = z.object({
  question: text(QUESTION_MAX),
  key: NoticeReply,
  second: NoticeReply,
  third: NoticeReply.optional(),
  reveal: text(REVEAL_MAX),
});
export type WrittenPoint = z.infer<typeof WrittenPointSchema>;

/** The colleague who asks: chosen by the code, never by the model. */
export interface Colleague { name: string; role: string }

/**
 * The situation as the code completes it: the reply, with the colleague the code chose and the title the device made
 * (`situationFrom`). The counterparty the reply gave is not kept: the title holds it when it was used. `deciding`: on a plan whose
 * deciding circumstance is told by a fact, the question word of the fact the app named (`decidingFact`); `most` is then that word (D13).
 */
export type Situation = Omit<SituationReply, 'ask' | 'counterparty' | 'company'> & {
  title: string; ask: Colleague & { text: string };
  /**
   * The names this situation records on its scenario: the company's, as the reply gave it (absent where it gave none), and the other
   * side's, only where the title takes it (`usableName`). A look-alike's are held to the earlier scenario's (generate-checks.ts).
   */
  company?: string; other_side?: string;
  /** The app's choice of the fact that tells what decides the plan (`decidingFact`); absent where none was asked for. */
  deciding?: QuestionWord;
  /** Set where this situation was written on the brief path after the 'fact' path failed (`Scenario['deciding_in']`); absent otherwise. */
  deciding_in?: 'brief';
  /**
   * The deal type and the topic (a card id) the fit call chose for a plan with a statement that does less, when it chose them
   * (`generateScenario`). Carried so that a draft handed back to write its points keeps them; checked again where it is used.
   */
  fitted?: { deal_type: string; topic?: string };
};

/** A situation as it is passed back to write the points again (generate.ts `GenerateOptions.situation`): its title is the device's. */
export const GivenSituationSchema = SituationSchema.omit({ counterparty: true, company: true }).extend({ title: text(120) });

/** The longest other side's name a title takes. */
export const COUNTERPARTY_MAX = 60;
/** The title of a written scenario, as copy: the plan's deal type, first letter capitalized, and the other side's name. */
export const TITLE_FORM = '{Deal type}: {counterparty}';
/** The title when the reply gave no usable name: the deal type and the colleague's first name. */
export const TITLE_FALLBACK_FORM = "{Deal type}: {name}'s question";
/**
 * M140 (copy batch 12, which re-exports it; the engine takes nothing from ui/). A look-alike's title: `TITLE_FORM` with its ending, so the
 * look-alike and its earlier scenario, which share a deal type and an other side, do not read the same in the list.
 */
export const SECOND_LOOK_TITLE_FORM = '{Deal type}: {counterparty}, a second look';
/** M141 (copy batch 12). A look-alike's title when the other side's name is not usable: `TITLE_FALLBACK_FORM` with the same ending. */
export const SECOND_LOOK_FALLBACK_FORM = "{Deal type}: {name}'s question, a second look";
/** The ending both second-look forms add to the forms before them. */
const SECOND_LOOK_ENDING = SECOND_LOOK_TITLE_FORM.slice(TITLE_FORM.length);

/** A title without the second look's ending, where it has one: an earlier title as a writer is given it, so the ending is not echoed. */
export function withoutSecondLook(title: string): string {
  return title.endsWith(SECOND_LOOK_ENDING) ? title.slice(0, -SECOND_LOOK_ENDING.length) : title;
}
/** Which form a title took: the other side's name, or the colleague's. */
export type TitleForm = 'counterparty' | 'colleague';

const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A name as a title takes it: it opens with a capital letter or a digit ("Corvane", "3Point Labs"), never a phrase in lower case. */
const OPENS_AS_A_NAME = /^[\p{Lu}\p{N}]/u;

/** Whether a name stands in the brief exactly as given, as whole words in the same case. */
export function standsIn(name: string, brief: string): boolean {
  const n = tidy(name);
  return n !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, 'u').test(brief);
}

/** A name the title takes: it stands in the brief (`standsIn`), opens as a name, is at most 60 characters and names no real company. */
export function usableName(name: string, brief: string): boolean {
  const n = tidy(name);
  return standsIn(n, brief) && OPENS_AS_A_NAME.test(n) && n.length <= COUNTERPARTY_MAX && realNameIn(n) === null;
}

/**
 * The title the device writes: `TITLE_FORM` when the counterparty, trimmed, opens with a capital letter or a digit, stands
 * in the brief exactly as given (as whole words, in the same case), is at most 60 characters and names no real company
 * (`realNameIn`, the list a name in the brief is held to); otherwise `TITLE_FALLBACK_FORM`, never a refusal. With the form
 * used. The name goes in as given: a "$" in it is a character, never a replacement pattern. The device cannot tell the other
 * side's name from the learner's own company's, which also stands in the brief: given that, the title names the learner's
 * company, a wrong title and nothing more. `second`: a look-alike's, in the second look's forms (`SECOND_LOOK_TITLE_FORM`,
 * `SECOND_LOOK_FALLBACK_FORM`). The title is made from its parts, never from an earlier title, so a look-alike of a look-alike is
 * "a second look" once, never twice.
 */
export function titleFor(
  dealType: string, counterparty: string, brief: string, colleagueName: string, second = false,
): { title: string; form: TitleForm } {
  const deal = tidy(dealType);
  const head = deal.charAt(0).toUpperCase() + deal.slice(1);
  const name = tidy(counterparty);
  // Functions as replacements: a string replacement would read "$&", "$$" and the like in the name or the deal type.
  if (usableName(name, brief)) {
    const form = second ? SECOND_LOOK_TITLE_FORM : TITLE_FORM;
    return { title: form.replace('{Deal type}', () => head).replace('{counterparty}', () => name), form: 'counterparty' };
  }
  const form = second ? SECOND_LOOK_FALLBACK_FORM : TITLE_FALLBACK_FORM;
  return { title: form.replace('{Deal type}', () => head).replace('{name}', () => colleagueName), form: 'colleague' };
}

/**
 * A small stable string hash (FNV-1a, 32 bits), so the same id always gives the same colleague,
 * with a final mixing step: ids that differ only in their last characters (scenario-1,
 * scenario-2) otherwise differ little in the high bits the role is read from.
 */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** The colleague for a scenario id: a name and a business role, each picked from the id. */
export function colleagueFor(id: string): Colleague {
  const h = hash(id);
  return { name: COLLEAGUE_NAMES[pickFor(id, COLLEAGUE_NAMES.length)], role: COLLEAGUE_ROLES[(h >>> 16) % COLLEAGUE_ROLES.length] };
}

/** A place in a list of `n` picked from a scenario id, by the hash the colleague's name is picked by: the same id always gives the same place. */
export function pickFor(id: string, n: number): number {
  return hash(id) % n;
}

/**
 * A second place in a list of `n` picked from a scenario id, from other bits of the same hash: a list
 * whose length divides the names' would otherwise give each name the same place in it every time.
 */
export function pickOtherFor(id: string, n: number): number {
  return (hash(id) >>> 8) % n;
}

/**
 * The colleague's own first name as a speaker label at the start of an ask ("Nadia, ", "Nadia: ", "Nadia here. ",
 * "Nadia here - "), taken off with what is left capitalized. Any other leading name may be the person addressed and
 * stays; a narrated ask ("Nadia wrote: '…'") is no label and stays for the checks to refuse.
 */
function withoutLabel(text: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const label = new RegExp(`^\\s*${escaped}(?:\\s*[,:]|\\s+here\\s*[.,\\-\u2013\u2014])\\s*`, 'iu');
  const rest = text.replace(label, '');
  if (rest === text || rest.trim() === '') return text;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * The reply completed with the code's colleague; whatever the reply says of a name or role is ignored. The ask
 * loses a speaker label of the colleague's own name: this is the one place the reply becomes the situation, so
 * the ask that is checked, and the one that is kept, is the cleaned one.
 *
 * Two forms. The first takes a situation that already has its title (`GivenSituationSchema`) and returns a `Situation`;
 * it comes first so that an object literal is typed against it (its `most` stays a question word). The second, generic,
 * keeps whatever else the reply holds: `situationFrom` passes a reply without a title and adds the title after.
 */
export function withColleague(reply: z.infer<typeof GivenSituationSchema>, colleague: Colleague): Situation;
export function withColleague<R extends { ask: { text: string } }>(reply: R, colleague: Colleague): Omit<R, 'ask'> & { ask: Colleague & { text: string } };
export function withColleague<R extends { ask: { text: string } }>(reply: R, colleague: Colleague): Omit<R, 'ask'> & { ask: Colleague & { text: string } } {
  return { ...reply, ask: { name: colleague.name, role: colleague.role, text: withoutLabel(reply.ask.text, colleague.name) } };
}

/**
 * A situation reply as the situation the points are written against: the code's colleague (`withColleague`) and the
 * device's title (`titleFor`, from the plan's deal type), the counterparty taken out. With the form the title took. `deciding`: the
 * fact the app named for the plan (`decidingFact`), null where it named none; whatever the reply says of it is not read.
 */
export function situationFrom(
  reply: SituationReply, colleague: Colleague, dealType: string, deciding: QuestionWord | null = null, cast?: { dealType: string; otherSide: string },
): { situation: Situation; form: TitleForm } {
  // A key the reply carries for the deciding fact is not read, whatever it says: the app's choice stands, and `most` is that word.
  const { counterparty, company, deciding: _unread, deciding_in: _unreadIn, ...rest } = reply as Partial<SituationReply> & SituationReply & { deciding?: unknown; deciding_in?: unknown };
  const withAsk = decidingAsMost({ ...withColleague(rest, colleague), ...(deciding === null ? {} : { deciding }) });
  // A look-alike's title is made from its earlier scenario's deal type and other side, the cast the device keeps, in the second look's
  // forms (the lead's title C); the reply's own name is held to it by the checks.
  const { title, form } = cast ? titleFor(cast.dealType, cast.otherSide, withAsk.brief, colleague.name, true) : titleFor(dealType, counterparty, withAsk.brief, colleague.name);
  const named = tidy(company ?? '');
  const side = tidy(counterparty ?? '');
  return { situation: { title, ...withAsk, ...(named === '' ? {} : { company: named }), ...(usableName(side, withAsk.brief) ? { other_side: side } : {}) }, form };
}

/** A situation with the fact the app named as the one that matters most, whatever the reply marked (D13). */
export function decidingAsMost<S extends { most: QuestionWord; deciding?: QuestionWord }>(s: S): S {
  return s.deciding === undefined ? s : { ...s, most: s.deciding };
}

/** The id of the fact that tells the deciding circumstance (`f-<word>`), for the point step to store as its `depth.fact`; null when none was asked for. */
export function decidingFactId(situation: Pick<Situation, 'deciding'>): string | null {
  return situation.deciding === undefined ? null : `f-${situation.deciding}`;
}

/** A look-alike's first question (on the anchor's point of a plan with a flip): set by the device, whatever the reply's question was. */
export const CONTRAST_QUESTION = 'This looks like a situation you have worked through before. What is different here, and what does that change about how you would go at it?';

/** The point of a plan whose question is `CONTRAST_QUESTION`: with a flip, the anchor's (the picker puts it first); -1 otherwise. */
export function contrastPoint(plan: GeneratePlan): number {
  return plan.flip === undefined ? -1 : plan.targets.findIndex((t) => t.habit === plan.anchor);
}

/**
 * The sentence of the one fact a flipped look-alike turned (`CONTEXT_SAYS` of the flip's new pole), when its first point, which asks
 * what is different, is pressed in full: its key notice is that fact. Null with no flip, and where the flip made that point a "do
 * less" point, whose key notice is the call.
 */
export function turnedSaid(plan: GeneratePlan): string | null {
  const at = contrastPoint(plan);
  if (plan.flip === undefined || at < 0 || plan.targets[at].depth !== undefined) return null;
  return (CONTEXT_SAYS[plan.flip.dimension] as Record<string, string>)[plan.flip.to];
}

/**
 * The same sentence for the other case: the flip made the look-alike's first point a "do less" point (it has a depth statement),
 * whose key notice is the call and whose second notice is the fact that differs. Null with no flip, and where that point is
 * pressed in full (`turnedSaid` has it then).
 */
export function turnedSaidWhereLess(plan: GeneratePlan): string | null {
  const at = contrastPoint(plan);
  if (plan.flip === undefined || at < 0 || plan.targets[at].depth === undefined) return null;
  return (CONTEXT_SAYS[plan.flip.dimension] as Record<string, string>)[plan.flip.to];
}

/** The plan's target where less than the whole habit is the call: the first with a depth statement; null when none. */
export function lessTarget(plan: GeneratePlan): Target | null {
  return plan.targets.find((t) => t.depth !== undefined) ?? null;
}

/** The most dimensions a situation prompt lists as shown. */
export const SHOWN_MAX = 3;
const DIMENSIONS_IN_ORDER: readonly Dimension[] = ['stakes', 'complexity', 'reversibility', 'time', 'leverage', 'resources', 'relationship', 'watching'];

/**
 * The dimensions of a plan's context the situation shows (in the brief, or by the deciding fact): the flip's, then the tags of the
 * "do less" statement, each once, three at most. None without a context. Every other dimension is only not contradicted.
 */
export function shownDimensions(plan: GeneratePlan): Dimension[] {
  if (plan.context === undefined) return [];
  const all = [...(plan.flip ? [plan.flip.dimension] : []), ...(lessTarget(plan)?.depth?.tags ?? []).map((t) => t.dimension)];
  return [...new Set(all)].slice(0, SHOWN_MAX);
}

/** The dimensions of the context the situation is not to contradict: every one not shown, in the list's order. */
export function notContradicted(plan: GeneratePlan): Dimension[] {
  const shown = new Set(shownDimensions(plan));
  return plan.context === undefined ? [] : DIMENSIONS_IN_ORDER.filter((d) => !shown.has(d));
}

/**
 * How the situation shows what decides the plan: null with no context (the situation is written as before); with a "do less" target
 * or a flip, the plan's level's setting (`ORCHESTRATION.decidingShown`), unless the plan fell back to the brief (`decidingIn`: the
 * path actually taken); otherwise 'brief' (there is nothing to decide).
 */
export function situationPath(plan: GeneratePlan): 'brief' | 'fact' | null {
  if (plan.context === undefined) return null;
  if (lessTarget(plan) === null && plan.flip === undefined) return 'brief';
  if (plan.decidingIn === 'brief') return 'brief';
  return ORCHESTRATION.decidingShown[plan.level];
}

/** Whether a plan was written on the brief path where its level's setting says a fact tells what decides it (`decidingIn`): the scenario records it. */
export function fellBackToBrief(plan: GeneratePlan): boolean {
  return plan.decidingIn === 'brief' && plan.context !== undefined && (lessTarget(plan) !== null || plan.flip !== undefined) && ORCHESTRATION.decidingShown[plan.level] === 'fact';
}

/**
 * Which fact tells the circumstance a point turns on (a first setting, to be tuned by measurement): by the dimension the statement
 * turns on, the question word of the fact that would tell it. "Where" carries none.
 */
export const FACT_FOR: Readonly<Record<Dimension, Exclude<QuestionWord, 'where'>>> = {
  stakes: 'what',
  complexity: 'what',
  reversibility: 'how',
  time: 'when',
  leverage: 'why',
  resources: 'how',
  relationship: 'who',
  watching: 'who',
};

/**
 * What the brief and the colleague's message must not carry, by the dimension the statement (or the turned fact) turns on: the one thing
 * the named fact is to tell alone (a first setting, to be tuned by measurement). Said to the writer on the 'fact' path only.
 */
export const NOT_CARRIED: Readonly<Record<Dimension, string>> = {
  time: 'no date, deadline or word of urgency',
  resources: 'nothing of staffing, workload or budget',
  stakes: 'no amount and nothing of how much rides on this',
  complexity: 'nothing of how many parties or moving parts there are',
  reversibility: 'nothing of whether this could be changed or undone later',
  leverage: 'nothing of which side needs the deal more, or of other options either side has',
  relationship: 'nothing of whether the two have dealt before or will again',
  watching: 'nothing of who outside the deal is watching, or of what others do',
};

/** The facts a statement with no tag is given one of, by its id. */
const UNTAGGED_FACTS = ['what', 'why', 'how'] as const;

/** The fact a statement with no tag is given: the sum of its id's character codes, modulo three, picks one of what, why, how. */
export function untaggedFact(statementId: string): (typeof UNTAGGED_FACTS)[number] {
  let sum = 0;
  for (let i = 0; i < statementId.length; i++) sum += statementId.charCodeAt(i);
  return UNTAGGED_FACTS[sum % UNTAGGED_FACTS.length];
}

/**
 * The fact the app names as the one that tells what a plan's point turns on, where a fact tells it (`situationPath` 'fact'); null
 * otherwise. The dimension the plan turns on: the flip's, the one thing a look-alike's learner must find; else the first tag of the
 * "do less" statement as stored; a statement with no tag has none, and is given one of what, why, how by its id (`untaggedFact`).
 * The model is never asked.
 */
export function decidingFact(plan: GeneratePlan): QuestionWord | null {
  if (situationPath(plan) !== 'fact') return null;
  if (plan.flip !== undefined) return FACT_FOR[plan.flip.dimension];
  const depth = lessTarget(plan)?.depth;
  if (depth === undefined) return null;
  const tag = depth.tags[0];
  return tag === undefined ? untaggedFact(depth.statement) : FACT_FOR[tag.dimension];
}

/**
 * The dimensions whose words the brief and the message must not carry (`NOT_CARRIED`): every one the situation shows by a fact
 * (`shownDimensions`: the flip's, then the statement's tags, three at most), on the 'fact' path; none on any other path and for a
 * statement with no tag and no flip.
 */
export function notCarriedDimensions(plan: GeneratePlan): Dimension[] {
  return situationPath(plan) === 'fact' ? shownDimensions(plan) : [];
}

/**
 * The fact the scenario's variant changes, set by the code (D8): the flip turned back (to its `from`); else the "do less" statement's
 * the fact its look-alike would turn (`flipOf`, engine/less.ts, given `entries`, the habit's statements): that flip's dimension
 * and pole, the tag it moved on to and the pole it settled on included; where no look-alike is possible, the "do less"
 * statement's first tag turned to the pole a statement in full of the habit names (`turnedFor`, engine/context.ts); null where
 * the plan has no such tag, and the variant is the model's. Null for a plan with no context. Whether it is null never
 * depends on `entries`.
 */
export function variantOf(plan: GeneratePlan, entries: readonly DepthEntry[]): { dimension: Dimension; to: string } | null {
  if (plan.context === undefined) return null;
  if (plan.flip) return { dimension: plan.flip.dimension, to: plan.flip.from };
  const depth = lessTarget(plan)?.depth;
  const tag = depth?.tags[0];
  if (depth === undefined || tag === undefined) return null;
  const look = flipOf(entries, plan.context, { statement: depth.statement });
  if (look !== null) return { dimension: look.flip.dimension, to: look.flip.to };
  return { dimension: tag.dimension, to: turnedFor(entries, plan.context, tag) };
}

/**
 * The stems of a card a point prompt may carry: under every question word in a fixed order, those
 * `keep` accepts, eight at most. The device's checks pass the filter (generate-checks.ts `shownStems`).
 */
const STEM_ORDER = ['who', 'what', 'when', 'where', 'why', 'how', 'whether'] as const;
const STEMS_MAX = 8;
export function promptStems(card: HabitCard, keep: (stem: string) => boolean): string[] {
  return STEM_ORDER.flatMap((w) => card.question_stems[w] ?? []).filter(keep).slice(0, STEMS_MAX);
}

/** A label as the hand-written ones are: sentence case. */
const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A statement's words, read by its app id alone (no other statement's are read). Throws, naming the id, when the content holds none.
 */
export function statementProse(content: Pick<Content, 'depthProse'> | undefined, statementId: string): DepthProse {
  const prose = content?.depthProse?.(statementId) ?? null;
  if (prose === null) throw new Error(`the content holds no words for the statement "${statementId}"`);
  return prose;
}

/**
 * What a point stores from its target beyond its habit and text: the depth of a "do less" target, built from the target and
 * the statement's words (`depthBlockOf`), with the deciding fact when one was asked for; or the neutral question of a target
 * that asks it, with its basis's words when it has one. Nothing here comes from a reply.
 */
function fromTarget(t: Target | undefined, situation: Situation, content: Pick<Content, 'depthProse'> | undefined): Pick<Scenario['points'][number], 'depth' | 'ask'> {
  if (t === undefined) return {};
  const fact = decidingFactId(situation);
  const out: Pick<Scenario['points'][number], 'depth' | 'ask'> = {};
  if (t.depth !== undefined) out.depth = depthBlockOf(t.depth, statementProse(content, t.depth.statement), fact ?? undefined);
  if (t.ask !== undefined) {
    const b = t.ask.basis;
    out.ask = b === undefined ? {} : {
      basis: { statement: b.statement, when: statementProse(content, b.statement).when, call: b.call, placed: b.placed, ...(b.placed && b.placedConfirmed ? { placedConfirmed: true as const } : {}), ...(b.reworded ? { reworded: true as const } : {}) },
    };
  }
  return out;
}

/**
 * The scenario a situation and its points describe, one point per target of the plan, in order.
 * Everything the model may not set comes from the plan or from code. The plan is taken as given:
 * generateScenario passes it through planAsWritten first, with the targets actually written. `content`: where the words of a
 * statement a point is stored from are read (a "do less" target's, or the basis of one that asks the neutral question); a point
 * for such a target without them throws, naming the statement.
 */
export function assembleScenario(situation: Situation, points: WrittenPoint[], plan: GeneratePlan, id: string, model: string, content?: Pick<Content, 'depthProse'>): Scenario {
  const notice = (n: { label: string; text: string }) => ({ label: sentenceCase(n.label), text: n.text });
  const s = situation;
  return {
    id,
    title: s.title,
    kind: plan.kind,
    level: plan.level,
    // The context's sizing stands where the plan has one: the reply's is not read.
    sizing: plan.context ? sizingOf(plan.context) : { stakes: s.sizing.stakes, complexity: s.sizing.complexity, reversibility: s.sizing.reversibility, time: s.sizing.time },
    ask: { name: s.ask.name, role: s.ask.role, text: s.ask.text },
    brief: s.brief,
    suggestions: WORDS.map((word) => ({ id: `sg-${word}`, word, text: s.facts[word].question, fact: `f-${word}` })),
    facts: WORDS.map((word) => {
      const f = s.facts[word];
      return { id: `f-${word}`, text: f.text, word, matters: s.most === word ? 'most' : f.matters ? 'yes' : 'no', why: f.why, who_knows: f.who_knows };
    }),
    points: points.map((p, i) => ({
      habit: plan.targets[i]?.habit ?? '',
      target: plan.targets[i]?.criterion ?? '',
      question: p.question,
      notices: [p.key, p.second, ...(p.third ? [p.third] : [])].map(notice),
      reveal: p.reveal,
      ...fromTarget(plan.targets[i], s, content),
    })),
    topics: [...plan.topics],
    advise: { audience: s.advise.audience, good_points: [...s.advise.good_points] },
    // Where the code set the changed fact (variantOf), the earlier answer no longer holds, whatever the reply said.
    // Only whether the code set it is read here, which never depends on the statements, so none are passed (the callers that check a draft have no content).
    variant: { changed_fact: s.variant.changed_fact, still_holds: variantOf(plan, []) === null ? s.variant.still_holds : false, why: s.variant.why },
    source: 'generated',
    // What a look-alike with one fact turned keeps (picker.ts): the plan's industry and deal type.
    industry: plan.industry,
    deal_type: plan.dealType,
    // The names a look-alike keeps: the company's and the other side's as the brief writes them (set in situationFrom).
    ...(s.company !== undefined ? { company: s.company } : {}),
    ...(s.other_side !== undefined ? { other_side: s.other_side } : {}),
    generator_model: model,
    reviewed: false,
    ...(plan.context ? { context: { ...plan.context } } : {}),
    // Where the plan fell back to telling the deciding circumstance in the brief, the scenario says so.
    ...(fellBackToBrief(plan) ? { deciding_in: 'brief' as const } : {}),
    // A flip is stored only beside the context it changed (a plan with a flip and no context is not written).
    ...(plan.context && plan.flip ? { flipped: { ...plan.flip } as Flip } : {}),
  };
}
