import { keepsSomething } from '@/content/depth';
import type { Fact, HabitCard, Point, Rung, Scenario } from '@/content/schema';
import { adviseCoaching } from '@/engine/advise-length';
import { assemble, BudgetError, CHARS_PER_TOKEN, MAX_ANSWER_CHARS, newestLines, SLOTS } from '@/engine/budget';
import { ENDING_FOR_MODEL, RUNG_NAME, type Ending } from '@/engine/ladder';
import { OWN_RULES } from '@/engine/own/read';
import type { EarlierAnswers } from '@/engine/quote';
import type { NarrativeRow } from '@/engine/readback';

type Prompt = { system: string; user: string };

// The mentor's voice, from the product spec section 6.6. It is instruction
// text for the model, so it names the banned words in order to ban them.
// The partial-answer rule is for the mentor's replies to an answer in conversation. The reason
// and the Reflect narrative use the base rules without it: it invites "partial" and "half".
export const PARTIAL_ANSWER_RULE = 'A partial answer is named as partial: "you have half of it".';
const NO_WRONG = '- Never use the words "wrong" or "incorrect". A miss is "not yet".';
const PRETEND = '- Never pretend. Do not call an answer right to be kind.';
// The model names no habit: the card's name, where one is named, is added by the device (HABIT_AT_WORK in analyse.ts).
const OWN_WORDS = "- Say something specific that was right, in the learner's own words. Do not name a habit.";
const ONE_QUESTION = '- Ask one question at a time, short enough to read at a glance.';
const voice = (noWrong: string): string[] => [
  'Voice: you are an unnamed mentor, a patient senior colleague: warm, direct, unhurried.',
  OWN_WORDS,
  '- Never give generic praise. Nothing like "Great job" or "Good thinking" that could attach to any answer.',
  noWrong,
  PRETEND,
  '- Asking for help is normal; treat it as what a junior does with a mentor.',
  ONE_QUESTION,
  '- Use plain words. Explain a term of art the first time it appears.',
];
export const VOICE_BASE_RULES = voice(NO_WRONG).join('\n');
/** The base rules for a follow-up: no rule to credit what was right or to name the habit, since the answer has not reached it. */
export const VOICE_FOLLOW_UP_RULES = voice(NO_WRONG).filter((rule) => rule !== OWN_WORDS).join('\n');
export const VOICE_RULES = voice(`${NO_WRONG} ${PARTIAL_ANSWER_RULE}`).join('\n');
/** `VOICE_RULES` without the rule to ask a question, for the written changed-fact note, which asks nothing (ruling P-7). */
export const VOICE_RULES_NO_QUESTION = voice(`${NO_WRONG} ${PARTIAL_ANSWER_RULE}`).filter((rule) => rule !== ONE_QUESTION).join('\n');
/**
 * The voice of every prompt of a session on the learner's own scenario. It has no line that asks what was right (the
 * rule to credit what was right, the rule not to call an answer right), no partial-answer rule and no rule to ask a
 * question: on the learner's real matter each invites a statement about whether they are right. Each prompt says
 * whether it may ask.
 */
export const VOICE_OWN_RULES = voice(NO_WRONG)
  .filter((rule) => rule !== OWN_WORDS && rule !== PRETEND && rule !== ONE_QUESTION)
  .join('\n');
/** The base rules that apply to the Reflect narrative: it must not ask, and it has no learner words to quote. */
export const VOICE_NARRATIVE_RULES = voice(NO_WRONG)
  .filter((rule) => rule !== OWN_WORDS && rule !== ONE_QUESTION)
  .join('\n');

/** Cuts text to at most `maxChars`, ending in an ellipsis when cut. */
export const fit = (text: string, maxChars: number): string => (text.length <= maxChars ? text : `${text.slice(0, maxChars - 1).trimEnd()}…`);

function checkAnswer(text: string, what: string): void {
  if (text.length > MAX_ANSWER_CHARS) {
    throw new BudgetError(`The ${what} is ${text.length} characters; the most allowed is ${MAX_ANSWER_CHARS}. The interface should have capped it.`);
  }
}

const askLine = (s: Pick<Scenario, 'ask'>): string => `${s.ask.name} (${s.ask.role}) asks: ${s.ask.text}`;

/** The learner's own scenario: its prompts carry the own-scenario rules and its restated situation in place of an ask. */
export const isOwn = (s: Pick<Scenario, 'source'>): boolean => s.source === 'own';

/** Added to the reader's role on an own scenario (ruling T26-h). */
export const OWN_READER_LINE = 'Judge whether the answer shows the habit. Do not judge whether it is right on the law.';

/**
 * The scenario slot of an own scenario, used where a seed's ask and facts go: the mentor's restatement and the facts
 * it states, cut so the slot keeps `reserve` characters free for what a prompt adds after it. Never the text as sent,
 * and nothing the learner typed later. Throws when the scenario has no own block.
 */
export function ownScenarioSlot(s: Pick<Scenario, 'own'>, reserve = 0): string {
  const own = s.own;
  if (!own) throw new Error('This scenario is not the learner\'s own: it has no restated situation.');
  const head = 'The situation, as the mentor restated it:';
  const factsHead = 'The facts it states:';
  const total = SLOTS.scenario * CHARS_PER_TOKEN - reserve;
  const restated = fit(own.restated, Math.max(40, Math.min(own.restated.length, Math.floor(total / 3))));
  const top = `${head}\n${restated}`;
  if (own.stated.length === 0) return top;
  const room = total - top.length - factsHead.length - 2;
  const each = Math.max(20, Math.floor(room / own.stated.length) - 3);
  return `${top}\n${factsHead}\n${own.stated.map((f) => `- ${fit(f, each)}`).join('\n')}`;
}

/** Where a prompt's scenario goes: a seed's ask and facts, or an own scenario's restated situation. */
const situationSlot = (s: Scenario, reserve = 0): string => (isOwn(s) ? ownScenarioSlot(s, reserve) : scenarioSlot(s, [], false, reserve));

// The scenario slot gets the ask and facts, each trimmed so a long scenario still fits.
export function scenarioSlot(s: Pick<Scenario, 'title' | 'ask'>, facts: Fact[], withIds: boolean, reserve = 0): string {
  const total = SLOTS.scenario * CHARS_PER_TOKEN - reserve;
  const head = `${fit(s.title, 120)}\n${fit(askLine(s), 600)}`;
  if (facts.length === 0) return head;
  const each = Math.max(60, Math.floor((total - head.length - 40) / facts.length) - 12);
  const lines = facts.map((f) => (withIds ? `- ${f.id}: ${fit(f.text, each)}` : `- ${fit(f.text, each)}`));
  return `${head}\n${withIds ? 'Facts the learner can ask about (id: text):' : 'Facts the learner has found:'}\n${lines.join('\n')}`;
}

function cardSlot(card: HabitCard, point?: Point): string {
  const parts = [`Habit card id: ${card.id}`, `Habit: ${card.name}`, `In one line: ${fit(card.one_line, 300)}`];
  const target = point ? card.criteria.find((c) => c.id === point.target) : undefined;
  if (target) parts.push(`What this point practises: ${fit(target.statement, 500)}`);
  return parts.join('\n');
}

export function matchFactPrompt(s: Pick<Scenario, 'title' | 'ask' | 'facts'>, question: string): Prompt {
  checkAnswer(question, 'question');
  const role = [
    "You match a learner's question to one fact in a scenario. You write nothing the learner reads.",
    'Reply with JSON only, in exactly this shape: { "fact": "<one of the listed fact ids>" | null }',
    "Use null when the question matches no listed fact. Never invent an id. Match on meaning, not on wording.",
  ].join('\n');
  return assemble({ role, scenario: scenarioSlot(s, s.facts, true), answer: question });
}

/** Heads the learner's answers at earlier points of the session, in the read prompt's conversation slot. */
export const EARLIER_HEADING = 'What the learner wrote at earlier points of this session:';

/**
 * The design session's option (b), 2026-11-26: in a read prompt whose turns hold facts the colleague handed over, those facts stand
 * in a block of their own under FACTS_GIVEN_HEADING, at the end of the conversation slot, and the learner's answer is headed
 * LEARNERS_ANSWER_HEADING. No sentence tells the reader anything about them: the layout does the work. With no fact handed over the
 * prompt is what it was, byte for byte.
 */
export const FACTS_GIVEN_HEADING = 'FACTS GIVEN';
export const LEARNERS_ANSWER_HEADING = "THE LEARNER'S ANSWER";
const COLLEAGUE_LINE = 'colleague: ';

/** The turns with the colleague's lines taken out (`talk`), and the facts block they make (empty with none). */
function factsApart(recent: readonly string[]): { talk: string[]; facts: string } {
  const given = recent.filter((l) => l.startsWith(COLLEAGUE_LINE)).map((l) => l.slice(COLLEAGUE_LINE.length));
  return { talk: recent.filter((l) => !l.startsWith(COLLEAGUE_LINE)), facts: given.length === 0 ? '' : `${FACTS_GIVEN_HEADING}\n${given.join('\n')}` };
}

/** The conversation slot with the facts block after it, a blank line between; and the heading the answer then takes. */
const withFacts = (conversation: string, facts: string): string => (facts === '' ? conversation : [conversation, facts].filter((x) => x !== '').join('\n\n'));
const answerHeading = (facts: string) => (facts === '' ? {} : { headings: { answer: LEARNERS_ANSWER_HEADING } });
/** The reader's rule when it is given those answers: this answer is judged first, and earlier words only stand in for it. */
export const CARRIED_READER_LINE =
  "Judge this answer first. Where this answer states a notice, quote this answer's words. Only for a notice this answer does not state, and that the learner already stated in the earlier answers above, mark it shown and quote those earlier words.";
/** The least room a point's line of the earlier block may have; with less, the block is left out whole. */
const MIN_EARLIER_SHARE = 40;

/**
 * The learner's answers at earlier points, under EARLIER_HEADING, one line per point labelled by its place ("Point 1:"),
 * a point's answers on one line, in at most `room` characters and at most half the conversation slot, each point an
 * equal share. Empty when no earlier point has a typed answer, or when a point's share would be under MIN_EARLIER_SHARE.
 */
function earlierBlock(earlier: readonly EarlierAnswers[], room: number): string {
  const rows = earlier.filter((e) => e.answers.length > 0);
  if (rows.length === 0) return '';
  const most = Math.min(room, Math.floor((SLOTS.conversation * CHARS_PER_TOKEN) / 2));
  // Each row is preceded by a line break.
  const each = Math.floor((most - EARLIER_HEADING.length - rows.length) / rows.length);
  if (each < MIN_EARLIER_SHARE) return '';
  const oneLine = (a: string) => a.replace(/\s+/g, ' ').trim();
  return [EARLIER_HEADING, ...rows.map((e) => fit(`Point ${e.point + 1}: ${e.answers.map(oneLine).join(' / ')}`, each))].join('\n');
}

/**
 * `found[i]` is true when notice i was already found in an earlier answer on this point: the reader
 * is told so and asked for nothing on it. Notices are sent by their text, never their label.
 * `earlier`: the learner's typed answers at earlier points of the session. The recent turns on this point are fitted
 * first, cut exactly as they would be with none; the earlier answers (earlierBlock) take what room is left, at most
 * half the slot, ahead of them. With the block, the reader judges this answer first and quotes the earlier answers
 * only for a notice this answer does not state. With no block, the prompt is what it was before they existed.
 */
/** The reader's rule for the whole-habit entry on a point where less is the call. */
export const WHOLE_READER_LINE =
  'The last notice is marked "(the whole habit)": true if the answer does this habit here or says it would do it here, whatever it decides about how far to take it.';
/** The entry listed after the notices in the reading of the reply to the neutral question on a point pressed in full. */
export const HOLDING_BACK_ENTRY = 'The reply says this point is not worth pressing in full here.';
/** The reader's rule for that entry. */
export const HOLDING_BACK_READER_LINE =
  'The entry marked "(holding back)" is true only if the reply itself says this point is not worth pressing in full here. A reply that hedges, or lists considerations without saying so, does not show it.';

/** The entry listed after the notices of a point whose statement still keeps something (`keepsSomething`): the answer would do none of it. */
export const NOTHING_ENTRY = 'The answer would do none of it here and let the matter go entirely.';
/** The reader's rule for that entry. */
export const NOTHING_READER_LINE =
  'The entry marked "(doing none of it)" is true only if the answer itself says it would do none of it and let the matter go entirely. An answer that does or asks for any part of it does not show it.';

/** The text of a point's slot in the reading prompt, from its entries' lines. */
const readPointSlot = (s: Scenario, point: Point, notices: string): string =>
  `Question put to the learner: ${point.question}\nNotices, in order:\n${notices}\nHabit card ids "touched" may use: ${[...new Set(s.points.map((p) => p.habit))].join(', ')}`;

/**
 * Whether a point's reader is given the entry for doing none of it: the point's statement still keeps something, and the point's
 * slot holds the entry. A point stored before this entry existed may have no room for it (the refusal at writing applies to a
 * newly written point only): it is then read as before, with no such entry, and nothing is thrown because of it. Decided with the
 * longest marks every line can take, so the answer does not change from one reading of the point to the next.
 */
export function hasNothingEntry(s: Scenario, card: HabitCard, point: Point): boolean {
  const part = nothingEntryPart(s, card, point);
  return part !== null && part.length <= SLOTS.point * CHARS_PER_TOKEN;
}

/** The point part of the reading prompt for a point that keeps something, with the entry for doing none of it, at the longest marks; null on a point that keeps nothing. */
function nothingEntryPart(s: Scenario, card: HabitCard, point: Point): string | null {
  if (point.depth === undefined || !keepsSomething(point.depth)) return null;
  const more = extraEntry(card, point);
  const lines = [
    ...point.notices.map((n, i) => `${i + 1} (already found). ${n.text}`),
    `${point.notices.length + 1} (already found). ${NOTHING_ENTRY}`,
    ...(more === null ? [] : [`${point.notices.length + 2} (already found). ${more.text}`]),
  ].join('\n');
  return readPointSlot(s, point, lines);
}

/** How many characters the point part is over its room with the entry for doing none of it, as `hasNothingEntry` counts; 0 where it fits, and on a point that keeps nothing. */
export function nothingEntryOverflow(s: Scenario, card: HabitCard, point: Point): number {
  const part = nothingEntryPart(s, card, point);
  return part === null ? 0 : Math.max(0, part.length - SLOTS.point * CHARS_PER_TOKEN);
}

/** What the reader is given beyond the point's notices. `wholeFound`, `nothingFound`: that entry is already found. `holdingBack`: the reading is of the reply to the neutral question. */
export interface ReadExtra {
  wholeFound?: boolean;
  nothingFound?: boolean;
  holdingBack?: boolean;
}

/**
 * The entry listed after a point's notices, if any: the whole habit on a point where less is the call (its criterion's
 * statement), or "holding back" in the reading of the reply to the neutral question. At most one: a point that asks the
 * neutral question has no depth.
 */
export function extraEntry(card: HabitCard, point: Point, extra: ReadExtra = {}): { kind: 'whole' | 'holding'; text: string } | null {
  if (point.depth) return { kind: 'whole', text: fit(card.criteria.find((c) => c.id === point.target)?.statement ?? card.one_line, 500) };
  return extra.holdingBack ? { kind: 'holding', text: HOLDING_BACK_ENTRY } : null;
}

/** What the reader replies with, in every session; a session that is not own adds the placement (readAnswerPrompt). */
const READ_SHAPE =
  '{ "specifics": [{ "shown": boolean, "quote": "<the learner\'s words, or empty>" }, ...], "gap": "none" | "missing_idea" | "misapplied" | "misconception" | "incomplete", "touched": ["<habit card id>", ...] }';

export function readAnswerPrompt(
  s: Scenario,
  card: HabitCard,
  point: Point,
  answer: string,
  recent: string[],
  found: boolean[],
  earlier: readonly EarlierAnswers[] = [],
  extra: ReadExtra = {},
): Prompt {
  checkAnswer(answer, 'answer');
  const own = isOwn(s);
  const more = extraEntry(card, point, extra);
  const wholeHeld = more?.kind === 'whole' && extra.wholeFound === true;
  const nothing = hasNothingEntry(s, card, point);
  const nothingHeld = nothing && extra.nothingFound === true;
  const anyFound = point.notices.some((_, i) => found[i] === true) || wholeHeld || nothingHeld;
  // The facts the colleague handed over, apart (option (b)); they take their room first. None: `talk` is `recent`, and the room as it was.
  const { talk, facts } = factsApart(recent);
  const room = SLOTS.conversation * CHARS_PER_TOKEN - (facts === '' ? 0 : facts.length + 2);
  // This point's turns, cut as the assembler would cut them alone: they are never cut further for earlier answers.
  const here = newestLines(talk.join('\n'), room);
  const block = earlierBlock(earlier, room - here.length - (here === '' ? 0 : 1));
  const carried = block !== '';
  const role = [
    "You read a learner's answer and judge, for each listed notice, whether it shows it, quoting the learner's words that show it. You write nothing the learner reads.",
    'Reply with JSON only, in exactly this shape:',
    // An own scenario is placed on no rung (the lead, 2026-11-23): its reader is asked for no placement.
    own ? READ_SHAPE : `${READ_SHAPE.slice(0, -2)}, "placement": "novice" | "competent" | "expert" }`,
    carried
      ? '- "specifics" has exactly one entry per listed notice, in the order listed. "shown" is true only if the answer shows that notice in any wording, or in the one case about the earlier answers given below.'
      : '- "specifics" has exactly one entry per listed notice, in the order listed. "shown" is true only if the answer shows that notice in any wording.',
    carried
      ? '- Each "quote" is copied word for word from the learner\'s answers at this point, at least three words, or the whole answer if it is shorter than six words. Only in the one case about the earlier answers given below is it copied from those earlier answers. Use an empty quote when "shown" is false.'
      : '- Each "quote" is copied word for word from the learner\'s answers, at least three words, or the whole answer if it is shorter than six words. Use an empty quote when "shown" is false.',
    ...(carried ? [`- ${CARRIED_READER_LINE}`] : []),
    ...(anyFound ? ['- Do not judge notices marked already found: give shown false and an empty quote.'] : []),
    '- Notice 1 is marked "(key)": it is the one that decides how the point ends. Judge it with particular care.',
    '- "gap" names the main thing missing; "none" when every notice is shown.',
    '- "touched" lists the habit card ids the answer used. It may contain only ids from the "Habit card ids" list below, and may be empty.',
    ...(own ? [] : ['- "placement" is one level, where this answer sits on those levels: the "Levels for this habit" given with the habit card.']),
    // Only on a point that presses: its second deciding notice needs the same care as the key one.
    // Not once that notice is already found: its line is marked "(already found)" instead.
    ...(point.press && found[point.press.notice] !== true
      ? [
          `- One notice is marked "(follow-up)": it decides whether the mentor asks one more question. Judge it with the same care, and on its own: true only if the answer itself states that idea${carried ? ', or in the one case about the earlier answers given above' : ''}. Showing the key notice does not show it.`,
        ]
      : []),
    // Only on a point where less is the call, while the whole habit is not yet found.
    ...(more?.kind === 'whole' && !wholeHeld ? [`- ${WHOLE_READER_LINE}`] : []),
    ...(nothing && !nothingHeld ? [`- ${NOTHING_READER_LINE}`] : []),
    ...(more?.kind === 'holding' ? [`- ${HOLDING_BACK_READER_LINE}`] : []),
    // An own scenario: the habit is judged, never the law, under the own-scenario rules.
    ...(own ? [OWN_READER_LINE, OWN_RULES] : []),
  ].join('\n');
  const mark = (i: number) => (found[i] === true ? ' (already found)' : i === 0 ? ' (key)' : i === point.press?.notice ? ' (follow-up)' : '');
  const moreMark = more === null ? '' : wholeHeld ? ' (already found)' : more.kind === 'whole' ? ' (the whole habit)' : ' (holding back)';
  // The entry for doing none of it comes before the whole habit's, which stays the last.
  const at = point.notices.length + (nothing ? 1 : 0);
  const notices = [
    ...point.notices.map((n, i) => `${i + 1}${mark(i)}. ${n.text}`),
    ...(nothing ? [`${point.notices.length + 1}${nothingHeld ? ' (already found)' : ' (doing none of it)'}. ${NOTHING_ENTRY}`] : []),
    ...(more === null ? [] : [`${at + 1}${moreMark}. ${more.text}`]),
  ].join('\n');
  const pointSlot = readPointSlot(s, point, notices);
  // An own scenario's reader is sent no levels: it places nothing.
  const levels = own
    ? ''
    : [
        '',
        'Levels for this habit:',
        `Novice: ${fit(card.levels.novice, 300)}`,
        `Competent: ${fit(card.levels.competent, 300)}`,
        `Expert: ${fit(card.levels.expert, 300)}`,
      ].join('\n');
  return assemble({
    role,
    card: `${cardSlot(card, point)}${levels}`,
    scenario: situationSlot(s),
    point: pointSlot,
    conversation: withFacts(carried ? [block, here].filter((x) => x !== '').join('\n') : talk.join('\n'), facts),
    answer,
  }, answerHeading(facts));
}

/**
 * Reads a reply to a point's press. It asks one yes or no about the one idea pressed, which a
 * small model answers far more reliably than a full reading of every notice. The reader sees the
 * press question and that idea, and none of the point's other notices.
 */
export function readPressReplyPrompt(s: Scenario, point: Point, reply: string, recent: string[]): Prompt {
  if (!point.press) throw new Error('This point has no press to read a reply against.');
  checkAnswer(reply, 'reply');
  const role = [
    "You read a learner's reply to one follow-up question and judge only whether it supplies one idea. You write nothing the learner reads.",
    'Reply with JSON only, in exactly this shape: { "supplies": boolean, "quote": "<the learner\'s words, or empty>" }',
    '- True if the reply supplies the idea in any wording, however briefly: a few words that answer the question are enough.',
    '- False if the reply avoids the question, rejects the idea, or says the learner does not know.',
    '- "quote" is copied word for word from the learner\'s reply, at least three words, or the whole reply if it is shorter than six words. Use an empty quote when "supplies" is false.',
  ].join('\n');
  const pointSlot = `Follow-up question put to the learner: ${point.press.question}\nIdea looked for: ${point.notices[point.press.notice].text}`;
  // The facts the colleague handed over stand apart here too (option (b)).
  const { talk, facts } = factsApart(recent);
  return assemble({ role, scenario: scenarioSlot(s, [], false), point: pointSlot, conversation: withFacts(talk.join('\n'), facts), answer: reply }, answerHeading(facts));
}

/**
 * Where the answer that credits the habit sits on the habit's ladder, capped, and how the point went. `levels`: the lines
 * the acknowledgement is told, when not the card's (the "do less" ladder, on a point where the call was made).
 */
export interface LadderNote {
  rung: Rung;
  ending: Ending;
  levels?: HabitCard['levels'];
}

/** Told to an acknowledgement that is told how the point went: a written one with its ladder, and an own one. */
export const KEY_AFTER_QUESTION_RULE = 'Do not say the key idea came after a question unless "How the point went" says it did.';

/** Told to the acknowledgement of the whole habit done on a point where less may be the call. */
export const SAY_NOTHING_OF_DEPTH = 'Say nothing about how far this point should be taken.';

const NEXT_RUNG: Record<Rung, Rung | null> = { novice: 'competent', competent: 'expert', expert: null };

/**
 * The rung this answer reads at, the next level's line (so what would move it up is the card's),
 * and how the point went. The next level is not named: a capped note never names a rung above it.
 */
function ladderSlot(card: HabitCard, ladder: LadderNote): string {
  const next = NEXT_RUNG[ladder.rung];
  const levels = ladder.levels ?? card.levels;
  return [
    `This answer reads as: ${RUNG_NAME[ladder.rung]} ("${fit(levels[ladder.rung], 300)}")`,
    ...(next ? [`What the next level up looks like: "${fit(levels[next], 300)}"`] : []),
    `How the point went: ${ENDING_FOR_MODEL[ladder.ending]}`,
  ].join('\n');
}

/**
 * `repliedTo` is the point whose press the learner has just answered, when the answer is that
 * reply. The line is then about what the reply added, not the habit already credited.
 * `ladder` is given only on the acknowledgement that credits the habit: the model is then asked for
 * a second paragraph, after a blank line, on why the answer reads at that rung. `rules` (OWN_RULES) marks a session
 * on the learner's own scenario: its voice is VOICE_OWN_RULES and it asks what the answer shows of the habit, and
 * nothing about being right. `whole`: the acknowledgement of the whole habit done on a point where less may be the call,
 * before the neutral question: it is given no ladder and asks for no reason, and is told SAY_NOTHING_OF_DEPTH.
 * `went`: on the credit of an own session, which has no ladder, how the point went: the point slot is that line alone
 * and the model is told KEY_AFTER_QUESTION_RULE; nothing about a level.
 */
export function acknowledgePrompt(
  card: HabitCard, quote: string, answer: string, repliedTo?: Point, ladder?: LadderNote, rules?: string, feedback?: string, whole = false, went?: Ending,
): Prompt {
  if (repliedTo && !repliedTo.press) throw new Error('This point has no press, so there is no reply to acknowledge.');
  if (repliedTo && ladder) throw new Error('A reply to a press credits nothing new, so it is not placed on the ladder.');
  if (whole && (ladder || repliedTo)) throw new Error('The acknowledgement of the whole habit has no ladder and is not a reply.');
  // An own scenario places an answer on no rung (the lead, 2026-11-23), so its acknowledgement is told none.
  if (rules && ladder) throw new Error('An acknowledgement in a session on the learner\'s own scenario is given no ladder: it places nothing.');
  if (went && (!rules || repliedTo || whole)) throw new Error('Only the credit of an own session is told how the point went apart from a ladder.');
  checkAnswer(answer, 'answer');
  const press = repliedTo?.press;
  const role = [
    rules ? VOICE_OWN_RULES : ladder ? VOICE_BASE_RULES : VOICE_RULES,
    '',
    rules
      ? "Write one or two sentences of plain text, with no markdown and no JSON. Say what the answer shows of the habit, in the learner's own words, and name the habit. Say nothing about the matter itself. Do not ask a question."
      : press
      ? 'Write one or two sentences of plain text, with no markdown and no JSON. The learner has just answered a follow-up question and supplied the idea given below. Say what their reply added, in their own words, and why it matters. The habit was already credited, so do not credit it again. Do not ask a question.'
      : 'Write one or two sentences of plain text, with no markdown and no JSON. Say what the learner got right in their own words. Do not ask a question.',
    ...(whole ? [SAY_NOTHING_OF_DEPTH] : []),
    ...(ladder
      ? [
          'Then a blank line, then one sentence on why the answer reads at that level and what would move it up. Speak of the answer, never of the learner as a person.',
          'Say why the answer reads at that level from what it shows against the level lines given, in the words of those level lines.',
          'Do not call the answer "partial", "incomplete" or "half".',
          "Say what the answer shows and what, from the next level's line, would move it up.",
          KEY_AFTER_QUESTION_RULE,
        ]
      : []),
    // An own session's credit is told how the point went, and nothing about a level (the lead, 2026-11-23).
    ...(went ? [KEY_AFTER_QUESTION_RULE] : []),
    // An own scenario's rules (OWN_RULES), when the session is on one.
    ...(rules ? ['', rules] : []),
  ].join('\n');
  const label = '\nPhrase to build on: ';
  const room = Math.min(300, SLOTS.answer * CHARS_PER_TOKEN - answer.length - label.length);
  const said = quote.trim() && room > 0 ? `${label}${fit(quote.trim(), room)}` : '';
  const point = press
    ? `Follow-up question the learner answered: ${press.question}\nIdea their reply supplied: ${repliedTo.notices[press.notice].text}`
    : ladder
      ? ladderSlot(card, ladder)
      : went
        ? `How the point went: ${ENDING_FOR_MODEL[went]}`
        : undefined;
  // `feedback`: on an own session's re-ask, what was refused (B2).
  return assemble({ role, card: cardSlot(card), point, conversation: feedback, answer: `${answer}${said}` });
}

/** A row of the narrative for a point closed on the whole habit where the call was to do less. */
export const WHOLE_ONLY_NARRATIVE = 'the call here was to do less; the answer did the whole habit, and the mentor said so.';
/** A row of the narrative for a point where the whole habit came first and the call came after the neutral question. */
export const AFTER_QUESTION_NARRATIVE = 'the answer did the whole habit; asked how hard the point was worth pressing, it then made the call.';

/**
 * One point of the session, said so a model cannot misread it: a shown point was not found, a
 * point moved on was not assessed, and a credit with no checked read says only that it was found.
 */
function narrativeSentence(r: NarrativeRow): string {
  if (r.wholeOnly) return WHOLE_ONLY_NARRATIVE;
  if (r.afterQuestion) return AFTER_QUESTION_NARRATIVE;
  if (r.ending === 'shown') return 'the learner was shown the answer and did not find it.';
  if (r.ending === 'moved_on') return 'not assessed; the learner moved on.';
  const how = r.ending === 'unaided' || r.ending === 'unaided_pressed' ? 'at the first ask, with no help' : "after the mentor's follow-up";
  if (r.found.length === 0) return `the learner found the key idea ${how}.`;
  const pressed = r.ending === 'unaided_pressed' || r.ending === 'with_help_pressed';
  return [
    `the answer found the key idea ${how}${pressed ? ', and the mentor then asked one more question about a specific it left out' : ''}.`,
    `It showed: ${r.found.join('; ')}.`,
    ...(r.open.length > 0 ? [`Still open: ${r.open.join('; ')}.`] : []),
    ...(r.rung ? [`It reads as ${RUNG_NAME[r.rung]}.`] : []),
  ].join(' ');
}

/**
 * The Reflect narrative. Built only from how each point ended (habit, ending, capped rung, the
 * labels of what was found and not), never from anything the learner typed. Each row gets an
 * equal share of the point slot. `rules`: an own scenario's (OWN_RULES).
 */
export function sessionNarrativePrompt(rows: NarrativeRow[], rules?: string, habits: readonly string[] = [], feedback?: string): Prompt {
  const role = [
    rules ? VOICE_OWN_RULES : VOICE_NARRATIVE_RULES,
    '',
    `Write two or three sentences of plain text: ${rules ? 'where the answers showed the habit most' : 'where the learner was strongest'} and what stays open. Speak of answers, not of the learner as a level. No numbers, scores or percentages.`,
    'Do not ask a question.',
    'Do not say what share or fraction of anything was found, such as "half".',
    'Say only what the rows below say.',
    'A point the learner was shown was not found by the learner: never describe it as answered or found.',
    ...(rules ? ['', rules] : []),
  ].join('\n');
  // An own session's writer is told the names of the session's habits, which are the only ones it may use (Task 11, fix round 1).
  const names = rules && habits.length > 0 ? `\n${NARRATIVE_NAMES_HEAD}\n${habits.map((h) => `- ${h}`).join('\n')}\n${NARRATIVE_NAMES_LINE}` : '';
  const total = Math.max(0, SLOTS.point * CHARS_PER_TOKEN - names.length);
  const each = Math.floor((total - Math.max(0, rows.length - 1)) / Math.max(1, rows.length));
  const line = (r: NarrativeRow): string => fit(`${r.habit}: ${narrativeSentence(r)}`, each);
  return assemble({ role, point: rows.map(line).join('\n') + names, conversation: feedback });
}

export const NARRATIVE_NAMES_HEAD = 'The habits this session practiced:';
export const NARRATIVE_NAMES_LINE = 'Name a habit only by one of these names, exactly as written, or name none.';

/**
 * One line for the prompts that ask for a margin note on the learner's draft: no opening verdict on the whole (ruling P-8).
 * Not in the written changed-fact prompt, which asks whether the reply fits what holds.
 */
export const NO_OPENING_VERDICT = "Do not open with a judgement of the learner's answer as a whole; start with something specific in it.";
/** The last note is read where there is no box to answer in (ruling P-7). */
export const NO_QUESTION_HERE = 'The learner cannot reply to this note, so ask nothing: end on a statement, not a question.';

/** `feedback`: on a re-ask, what was refused (the generator's own head line and the reason). */
export function draftNotePrompt(s: Scenario, draft: string, found: Fact[], feedback?: string): Prompt {
  checkAnswer(draft, 'draft');
  const role = [
    VOICE_RULES,
    '',
    "The learner wrote a short reply to the business. Write one margin note on it, as a senior colleague commenting on a draft.",
    NO_OPENING_VERDICT,
    ...adviseCoaching(draft),
    'Reply with JSON only, in exactly this shape: { "note": "<one margin note, at most 600 characters>" }',
  ].join('\n');
  const points = s.advise.good_points.map((p) => `- ${fit(p, 200)}`).join('\n');
  const extra = `\nThe reply is for: ${fit(s.advise.audience, 200)}\nA good reply would:\n${points}`;
  const scenario = scenarioSlot(s, found, false, extra.length) + extra;
  return assemble({ role, scenario, conversation: feedback, answer: draft });
}

/** `feedback`: on a re-ask, what was refused (the generator's own head line and the reason). */
export function variantPrompt(s: Scenario, reply: string, feedback?: string): Prompt {
  checkAnswer(reply, 'reply');
  const role = [
    VOICE_RULES_NO_QUESTION,
    '',
    'One fact in the scenario has changed. Say whether the learner\'s reply about the changed fact fits what holds, using the changed fact and the reason below.',
    // No NO_OPENING_VERDICT here: this prompt asks for a judgement of the reply as a whole, and no device check reads this note for a verdict.
    NO_QUESTION_HERE,
    'Reply with JSON only, in exactly this shape: { "note": "<at most 600 characters>" }',
  ].join('\n');
  const v = s.variant;
  const extra = [
    `Changed fact: ${fit(v.changed_fact, 300)}`,
    `The earlier answer ${v.still_holds ? 'still holds' : 'no longer holds'}.`,
    `Why: ${fit(v.why, 600)}`,
  ].join('\n');
  const scenario = `${scenarioSlot(s, [], false, extra.length + 1)}\n${extra}`;
  return assemble({ role, scenario, conversation: feedback, answer: reply });
}
