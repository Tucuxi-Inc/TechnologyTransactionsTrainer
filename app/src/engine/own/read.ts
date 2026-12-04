import { z } from 'zod';
import type { Catalog, Selection } from '@/content/catalog';
import { QuestionWordSchema } from '@/content/schema';
import type { Level, QuestionWord, Scenario } from '@/content/schema';
import { assemble, CHARS_PER_TOKEN, SLOTS, type Lend } from '@/engine/budget';
import { findIdentifiers, placeholdersIn } from '@/engine/own/identify';
import type { Vocabulary } from '@/engine/own/identify';
import type { Confirmed } from '@/engine/own/confirmed';
import { FEEDBACK_HEAD, FEEDBACK_LINE_MAX, FEEDBACK_MAX } from '@/engine/generate';
import { DATE_WORDS, sameWord, tokens } from '@/engine/generate-checks';
import { SAYS_WRONG as BANNED } from '@/engine/verdict';
import type { Finding } from '@/engine/generate-checks';
import { tidy } from '@/engine/generate-shape';
import { criterionFor, orderChain, shortlist } from '@/engine/picker';
import type { Target } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';
import { fit } from '@/engine/prompts';
import { POINT_CAPS } from '@/content/schema';
import { structuredWithRetry } from '@/provider/retry';
import type { CallResult, Provider } from '@/provider/types';
import { OTHER_SCRIPT_PROBLEM, otherScriptProblem } from '@/engine/script-check';

/**
 * The mentor reads a learner's own scenario: one model call restates it, lists what it states, gives the
 * questions an experienced counsel would ask, sizes it, and chooses the habits that fit from a short list
 * the device prepares. The device checks the reply and asks again, saying in plain words what was wrong.
 * Nothing here is stored, and no card body is loaded: the short list is built from the catalog's index.
 */

/** PRD §6.4's rules for a learner's own scenario, as instruction text. Every prompt of such a session carries them. */
export const OWN_RULES = [
  "Rules for a learner's own situation:",
  "- Never invent a fact about the matter. Use only what the learner's text says; where it is silent, leave it open or ask.",
  '- Never state a legal conclusion about the matter: not what the law requires, not who is liable, not whether a term is enforceable or valid.',
  '- Judge whether an answer shows the habit, never whether it is right on the law.',
  "- A reveal holds only the habit card's own reasoning; add no reasoning of your own about the matter.",
].join('\n');

/** The fixed line when the text gives too little to read (Global Constraints). */
export const THIN_LINE =
  "There isn't enough here for the mentor to work with yet. Add what happened, who is involved and what you are being asked to do.";
/** The fixed line when no usable reading came back (Global Constraints). */
export const COULD_NOT_READ = 'The mentor could not read that in a form this app can use. Try again, or choose a different model.';

/** One line of the short list the model chooses from: a card's id and what it is for. */
export interface IndexEntry { id: string; line: string }
/** How many cards the model is shown, at most: the device shortens, the model chooses. */
export const OWN_SHORTLIST = 12;
/** The longest one index line may be before the card slot asks for less. */
export const INDEX_LINE_MAX = 240;
/** The most cards a reading keeps, most fitting first. */
export const READ_CARDS_MAX = 6;
/** The longest a card's reason is kept in a target. */
export const REASON_MAX = 200;
/** The size of the reading's reply: a rich reading runs to about 950 to 1,250 tokens, and the local provider does not grow it on a truncation re-ask. */
export const READ_OWN_MAX_TOKENS = 1600;
/** A text of fewer words than this (counted on the text as typed) is thin on the device, and nothing is sent. */
export const OWN_READ_MIN_WORDS = 30;
/** The longest title kept as the model wrote it; a longer one is replaced on the device. */
export const TITLE_MAX = 120;
/** The longest title the device makes from the restatement. */
export const DEVICE_TITLE_MAX = 80;

export type OwnAudience = 'business colleague' | 'supervising lawyer' | 'client';
export const OWN_AUDIENCES: readonly OwnAudience[] = ['business colleague', 'supervising lawyer', 'client'];

export type OwnRead =
  | { thin: true }
  | {
      thin: false; title: string; restated: string; stated: string[];
      counsel: { word: QuestionWord; question: string; why: string }[];
      audience: OwnAudience; sizing: Scenario['sizing']; hypothetical: string;
      /** Most fitting first, up to six, each a teachable card the index listed. */
      cards: { id: string; why: string }[];
      /**
       * The topic card whose deal this situation is, one the topic list sent; null when the reply names none or no list was
       * sent. A reference card only: its plain words and glossary, never a fact about the matter.
       */
      topic: string | null;
    };
export type Reading = Extract<OwnRead, { thin: false }>;

const cap = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

/**
 * The short list sent to the model, best first: the OWN_SHORTLIST teachable cards most relevant to the
 * text (all of them when there are no more), each as its id and `{one_line} Use when: {first when_to_use}`,
 * cut to INDEX_LINE_MAX characters. Read from the catalog's compact index: nothing is fetched.
 */
export function cardIndex(catalog: Pick<Catalog, 'index' | 'summary'>, text: string): IndexEntry[] {
  return shortlist(catalog, text, OWN_SHORTLIST).flatMap(({ id }) => {
    const s = catalog.summary(id);
    return s ? [{ id, line: fit(tidy(`${s.one_line} Use when: ${s.when_to_use}`), INDEX_LINE_MAX) }] : [];
  });
}

/** How many topic cards the model is shown, at most (Q1): the device shortens, the model names one or none. */
export const OWN_TOPIC_SHORTLIST = 6;
/** The longest one topic line may be, its id and what the card is: `{id}: {what_it_is}`. */
export const TOPIC_LINE_MAX = 160;

/**
 * The topic cards sent with the reading, best first: the OWN_TOPIC_SHORTLIST topics most relevant to the text (all of
 * them when there are no more), each as its id and its `what_it_is`, the pair cut to TOPIC_LINE_MAX characters.
 * Relevance is the device's own overlap, as the habits' short list scores it: the text's stems (`index().stems`) that
 * a topic's name and what it is also hold, each weighed by `index().weight`, over the root of how many stems the topic
 * holds. Ties go by id, so the list is the same every time. Read from the catalog's compact entries: nothing is fetched.
 * Returns read.ts's own IndexEntry ({ id, line }), not content/index-cards.ts's.
 */
export function topicIndex(catalog: Pick<Catalog, 'topics' | 'index'>, text: string): IndexEntry[] {
  const topics = catalog.topics();
  if (topics.length === 0) return [];
  const index = catalog.index();
  const query = new Set(index.stems(text));
  return topics
    .map((t) => {
      const words = new Set(index.stems(`${t.name} ${t.what_it_is}`));
      let sum = 0;
      for (const w of query) if (words.has(w)) sum += index.weight(w);
      return { t, score: words.size === 0 ? 0 : sum / Math.sqrt(words.size) };
    })
    .sort((a, b) => b.score - a.score || (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : 0))
    .slice(0, OWN_TOPIC_SHORTLIST)
    .map(({ t }) => ({ id: t.id, line: fit(tidy(t.what_it_is), Math.max(1, TOPIC_LINE_MAX - t.id.length - 2)) }));
}

const INDEX_HEAD = 'The habits you may choose from, one per line: its id, then what it is and when to use it.';
const TOPIC_HEAD = 'The topic cards you may name, one per line: its id, then what it is.';

/** The index in `room` characters: every entry, each line cut to an equal share of the room when they would not all fit. */
function indexBlock(index: IndexEntry[], room: number): string {
  const share = Math.floor((room - INDEX_HEAD.length) / Math.max(1, index.length)) - 1;
  return [INDEX_HEAD, ...index.map(({ id, line }) => {
    const head = `- ${id}: `;
    return `${head}${fit(line, Math.max(1, share - head.length))}`;
  })].join('\n');
}

/** The topic list: each line `{id}: {what_it_is}`, cut to TOPIC_LINE_MAX characters. */
function topicBlock(topics: IndexEntry[]): string {
  return [TOPIC_HEAD, ...topics.map(({ id, line }) => `- ${fit(`${id}: ${line}`, TOPIC_LINE_MAX)}`)].join('\n');
}

/**
 * The card slot: the habits' index, then, only when topics were found, the topic list after it. The habits' index is
 * byte-identical with and without topics (cut to the card slot's own room, as before topic cards were offered); the
 * topic list is appended after it, in room the card slot borrows (TOPIC_LOANS).
 */
function cardBlock(index: IndexEntry[], topics: IndexEntry[]): string {
  const habits = indexBlock(index, cap('card'));
  return topics.length === 0 ? habits : `${habits}\n\n${topicBlock(topics)}`;
}

// The reply's shape and what each field holds. The topic's two lines are added only when a topic list is sent; without
// one the role is word for word what it was before topic cards were offered.
const SHAPE_TOPIC = '  "topic": "<an id from the list of topic cards>" | null,';
const FIELD_TOPIC = '- "topic" names the one topic card from the second list whose deal this situation is, or is null if none is. Use only ids that list gives.';
const ROLE_LINES: readonly string[] = [
  'You read a situation a lawyer wrote in their own words, for a mentor who helps them think it through. The text is under SCENARIO. An app checks your reply before the lawyer reads it.',
  OWN_RULES,
  'Reply with JSON only, in exactly this shape:',
  '{ "thin": true | false, "title": "<at most 120 characters>", "restated": "<at most 600 characters>",',
  '  "stated": ["<at most 200 characters>", up to 8 in all],',
  '  "counsel": [{ "word": "<who, what, when, where, why or how>", "question": "<at most 200 characters>", "why": "<at most 200 characters>" }, 1 to 6 in all],',
  '  "audience": "<business colleague, supervising lawyer or client>",',
  '  "sizing": { "stakes": 0-3, "complexity": 0-3, "reversibility": 0-3, "time": 0-3 },',
  '  "hypothetical": "<at most 300 characters>",',
  '  "cards": [{ "id": "<an id from the list of habits>", "why": "<at most 200 characters>" }, 1 to 6 in all] }',
  'What each field holds:',
  '- "title" names the situation in a few words.',
  '- "restated" restates the situation in a few lines, in plain words, using only what the text says.',
  '- "stated" lists the facts the text states, one fact per item, each only as the text gives it.',
  '- "counsel": the questions an experienced counsel would ask before advising, each with its question word and why the answer matters here.',
  '- "audience" is who the lawyer\'s advice is most likely for.',
  '- "sizing" runs from 0 (none) to 3 (high): how much is at stake, how tangled the matter is, how hard the outcome would be to undo, and how pressing the time is.',
  '- "hypothetical" is one sentence stating one fact of the situation changed, as it would then be true.',
  '- "cards" are the habits from the list that fit this situation, most fitting first, each with why it fits here. Use only ids the list gives.',
  '- When the text gives too little to do this, set "thin" to true and leave every other text and list empty.',
  'Use United States spelling. Never use the words "wrong" or "incorrect".',
];

/** The role: ROLE_LINES as they are, or with the topic's shape line after "hypothetical" and its field line after "cards". */
function roleOf(withTopics: boolean): string {
  if (!withTopics) return ROLE_LINES.join('\n');
  return ROLE_LINES.flatMap((line) =>
    line.startsWith('  "hypothetical": ') ? [line, SHAPE_TOPIC] : line.startsWith('- "cards" ') ? [line, FIELD_TOPIC] : [line],
  ).join('\n');
}

type Parts = Parameters<typeof assemble>[0];
const partsOf = (text: string, index: IndexEntry[], topics: IndexEntry[]): Parts => ({
  role: roleOf(topics.length > 0), card: cardBlock(index, topics), scenario: text,
});

/**
 * With a topic list, two slots the reading never fills are lent: the answer slot to the role (its two topic lines take it
 * past its own slot, which had some 25 characters to spare), and the point slot to the card slot (the topic list goes
 * after a habits' index that is cut exactly as before). The conversation slot is left alone, so a re-ask keeps its room.
 * The prompt's whole room does not grow. Without a topic list there is no loan, and the prompt is as it was.
 */
const TOPIC_LOANS: readonly Lend[] = [{ to: 'role', from: ['answer'] }, { to: 'card', from: ['point'] }];
const loansOf = (topics: IndexEntry[]): Lend[] => (topics.length > 0 ? [...TOPIC_LOANS] : []);

/**
 * The reading's prompt: the rules and the reply's form in `role`, the short list in `card` (then the topic list, when
 * `topics` holds any), the learner's text in `scenario`.
 */
export function ownReadPrompt(text: string, index: IndexEntry[], topics: IndexEntry[] = []): { system: string; user: string } {
  return assemble(partsOf(text, index, topics), { lend: loansOf(topics) });
}

// Text as it is checked: tidied first, so lengths are of what is kept. Empty is allowed by the schema
// (a thin reply leaves the fields empty); the device's checks say when a reading needs them filled.
const said = (max: number) => z.string().overwrite(tidy).max(max);
const score = z.number().int().min(0).max(3);

/**
 * The reply's shape, its caps the ones the prompt states. A card id that was not in the index sent is refused here.
 * Two are left to the device: the title is not capped here (one over TITLE_MAX is replaced on the device, never
 * refused), and more than six cards are accepted and cut to READ_CARDS_MAX rather than refused.
 * With `topicIds`, the reply also gives "topic": one of them or null; a topic id that was not in the list sent is refused
 * here, as a card id is. A reply that leaves "topic" out names none. With no `topicIds` the schema is what it was before
 * topic cards were offered: it has no "topic", and one a reply gives is not read.
 */
export function ownReadSchema(ids: readonly string[], topicIds: readonly string[] = []): z.ZodType<ReadReply> {
  const base = baseSchema(ids);
  if (topicIds.length === 0) return base as z.ZodType<ReadReply>;
  // "topic" stands before "cards", where the prompt's shape shows it: the keys are sent in the order the prompt shows them.
  const { cards, ...before } = base.shape;
  return z.object({ ...before, topic: z.enum(topicIds as [string, ...string[]]).nullable().optional(), cards }) as z.ZodType<ReadReply>;
}

function baseSchema(ids: readonly string[]) {
  return z.object({
    thin: z.boolean(),
    title: z.string().overwrite(tidy),
    restated: said(600),
    stated: z.array(said(200)).max(8),
    counsel: z.array(z.object({ word: QuestionWordSchema, question: said(200), why: said(200) })).max(6),
    audience: z.enum(OWN_AUDIENCES as [OwnAudience, ...OwnAudience[]]),
    sizing: z.object({ stakes: score, complexity: score, reversibility: score, time: score }),
    hypothetical: said(300),
    cards: z.array(z.object({ id: z.enum(ids as [string, ...string[]]), why: said(200) })).max(12),
  });
}
export type ReadReply = z.infer<ReturnType<typeof baseSchema>> & { topic?: string | null };

// ---- The device's checks on a reading ----

// The word helpers are the generator's own (`tokens`, `DATE_WORDS` in `generate-checks.ts`), so the two count words
// the same way. Whether a word is a name is not judged here: the reply check asks the on-device finder
// (`findIdentifiers` in identify.ts), so there is one rule for what is a name.

/** How many words a text holds, as the device counts them. */
export const wordCount = (text: string) => tokens(text).length;

/** A number as written: digits, with any %, $, comma or full stop inside them ("$240,000", "3.5%", the 30 of "30th"). */
const NUMBER = /\$?\d(?:[\d,.%]*\d)?%?/g;
/** A number as compared: without "$", "%" or the commas that group it, so "1,500" and "1500" are one number. */
const digitsOf = (text: string) => [...text.matchAll(NUMBER)].map((m) => m[0].replace(/[$,%]/g, ''));
const SMALL_NUMBERS: Record<string, number> = Object.fromEntries(
  [
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
    'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
  ].map((w, i) => [w, i + 1]),
);
for (const [i, w] of ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'].entries()) SMALL_NUMBERS[w] = (i + 2) * 10;
const LARGE_NUMBERS: Record<string, number> = { thousand: 1_000, million: 1_000_000 };

/**
 * The numbers a text gives: in digits in any grouping, and in words (one to nineteen, the tens, hundred, thousand,
 * million, and runs of them: "forty-five", "two hundred and fifty"). Each word's own value counts too.
 */
function numbersGiven(text: string): Set<string> {
  const out = new Set(digitsOf(text));
  let total = 0;
  let current = 0;
  let run = false;
  const end = () => {
    if (run) out.add(String(total + current));
    total = current = 0;
    run = false;
  };
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (w in SMALL_NUMBERS) {
      out.add(String(SMALL_NUMBERS[w]));
      current += SMALL_NUMBERS[w];
      run = true;
    } else if (w === 'hundred') {
      current = (current || 1) * 100;
      run = true;
    } else if (w in LARGE_NUMBERS) {
      total += (current || 1) * LARGE_NUMBERS[w];
      current = 0;
      run = true;
    } else if (!(w === 'and' && run)) end();
  }
  end();
  return out;
}

/** What a reading's string brings in that the text does not give, if anything. */
export type BroughtIn = 'placeholder' | 'name' | 'contact' | 'number' | 'date' | null;

/**
 * Whether a string the reading states brings in what the text does not give.
 * - A placeholder the paste screen used to write (`placeholdersIn`) that the text does not hold exactly. A text is sent
 *   as typed now and holds none of its own; the rule stays for own scenarios stored before (2026-11-23), whose text does.
 * - A number, unless the text gives it in digits (in any grouping) or in words. Not checked with `numbers: false`.
 * - A name or company the on-device finder (`findIdentifiers`) finds in the string and suggests, that the
 *   text does not hold: some word of it (bare, without a possessive) is not a word of the text, compared without case
 *   and with a plural's tolerance. A hyphenated word is held whole or by each of its parts ("Okafor-Nair"). A finding the finder only offers unticked is never a reason. Not checked with
 *   `names: false`.
 * - An email address, link, phone number or handle the finder finds in the string that the text does not hold
 *   (compared without case): a contact. Not checked with `names: false`. An amount is left to the number rule.
 * - A weekday or month, capitalized, wherever it stands, that the text never uses. Not checked with `dates: false`.
 * There is one finder: whatever it finds and suggests in the model's words, and the text does not hold, is refused, and
 * nothing else. The text it compares with is the learner's as typed (or, in an own scenario stored before 2026-11-23,
 * as sent after the replacements then made).
 * Its limits are the finder's, stated in identify.ts: an invented name made of words the cards write ("Alliance
 * Freight") passes; a name that is also a known word standing alone passes ("Mark said they would sign."); a name
 * that the cards write in that very form passes ("Banks agreed."), and so does one known only through an ending first in its
 * sentence ("Harding agreed."); in mid-sentence the finder finds it. A place or nationality is only offered, so never a reason.
 */
export function broughtIn(
  value: string, text: string, vocabulary: Vocabulary, { numbers = true, dates = true, names = true } = {},
): BroughtIn {
  const held = new Set(placeholdersIn(text));
  if (placeholdersIn(value).some((p) => !held.has(p))) return 'placeholder';
  if (numbers) {
    const given = numbersGiven(text);
    if (digitsOf(value).some((n) => !given.has(n))) return 'number';
  }
  const words = new Set(tokens(text).map((t) => t.key));
  if (names) {
    // The finder's memo of the last text it checked (for the preview the paste screen no longer shows) is not read
    // here: asking about the model's words never changes what is sent.
    const found = findIdentifiers(value, vocabulary);
    // a hyphenated finding ("Okafor-Nair") is held when the text holds it whole or holds each of its parts
    const held = (key: string) => sameWord(key, words) || (key.includes('-') && key.split('-').every((p) => p !== '' && sameWord(p, words)));
    const holds = (finding: string) => tokens(finding).every(({ key }) => held(key));
    if (found.some((f) => (f.kind === 'name' || f.kind === 'company') && f.suggested && !holds(f.text))) return 'name';
    const lower = text.toLowerCase();
    const contact = (k: string) => k === 'email' || k === 'link' || k === 'phone' || k === 'handle';
    if (found.some((f) => contact(f.kind) && !lower.includes(f.text.toLowerCase()))) return 'contact';
  }
  if (dates && tokens(value).some(({ word, key }) => /^\p{Lu}/u.test(word) && DATE_WORDS.has(key) && !sameWord(key, words))) return 'date';
  return null;
}

/** broughtIn as a yes or no. */
export function bringsIn(value: string, text: string, vocabulary: Vocabulary, options?: { numbers?: boolean; dates?: boolean; names?: boolean }): boolean {
  return broughtIn(value, text, vocabulary, options) !== null;
}

const found = (path: string, problem: string, says: string): Finding => ({ path, problem: `${path}: ${problem}`, says });
export const BRINGS_IN_NAME = 'uses a name the text does not give, or starts a sentence with a word that reads as one; use only the names in the text, and start sentences with ordinary words';
export const BRINGS_IN_FIGURE = 'names a number or date that the text does not give; use only what the text says';
/**
 * Kept for own scenarios stored before the text was sent as written (2026-11-23): their text holds the placeholders the
 * paste screen then wrote ("Name A", "[amount]"), and a model writing about them may use those and no others. A text sent
 * as typed holds none, so for it this line is said only when a model writes a placeholder of its own.
 */
export const BRINGS_IN_PLACEHOLDER = 'uses a placeholder the text does not hold; use only the placeholders in the text';
export const BRINGS_IN_CONTACT = 'gives an email address, link, phone number or handle that the text does not give; use only what the text says';
/** A field of the reply as the model wrote it: its JSON name, and an item's place in a list. */
const field = (name: string, i?: number) => (i === undefined ? `"${name}"` : `"${name}", item ${i + 1}`);

/**
 * Whether the model's title is kept as written: not empty, at most TITLE_MAX characters, neither "wrong" nor
 * "incorrect" (unless the text uses the word), and bringing in nothing the text does not give.
 */
function titleKept(title: string, text: string, vocabulary: Vocabulary): boolean {
  if (title === '' || title.length > TITLE_MAX) return false;
  if (!BANNED.test(text) && BANNED.test(title)) return false;
  return !bringsIn(title, text, vocabulary);
}

/** Words a device-made title does not end on. */
const TRAILING_FUNCTION_WORD = /(?:^|\s)(?:of|on|to|the|a|an|for|with|and|or|in|at|by|from)$/iu;

/** The device's title when the restatement's first sentence leaves nothing to keep ("And."). A draft for the lead. */
export const DEVICE_TITLE_EMPTY = 'Your own scenario';
/** Marks a device-made title does not end on: white space, a sentence's marks, a dash, a quote mark, a bracket, an ellipsis. */
const TRAILING_MARKS = /[\s.,;:!?\-‐‑‒–—―"'“”‘’«»()[\]{}…]+$/u;

/** A title ending in one of the bracketed placeholders the paste screen used to write ("[amount]", in a text stored before 2026-11-23): its closing bracket is kept. */
const ENDS_IN_PLACEHOLDER = /\[(?:email|amount|phone|link|handle)\]$/u;
/** Each closing quote mark, and the marks that open it: an opening straight or single mark stands first or after a space or bracket. */
const OPENERS: Record<string, RegExp> = {
  '"': /(?:^|[\s([{])"/u,
  '”': /“/u,
  "'": /(?:^|[\s([{])['‘’]/u,
  '’': /(?:^|[\s([{])['‘’]|‘/u,
  '»': /«/u,
};
/** Whether the last mark of `s` closes a quotation the title opens, or a placeholder: then it is kept. */
function closesKept(s: string): boolean {
  if (ENDS_IN_PLACEHOLDER.test(s)) return true;
  const opener = OPENERS[s.at(-1) ?? ''];
  // a quotation of words: a quote around nothing but marks ('"—"') is not kept
  return opener !== undefined && opener.test(s.slice(0, -1)) && /[\p{L}\p{N}]/u.test(s);
}

/**
 * The title the device makes: the restatement's first sentence, cut at a word boundary to DEVICE_TITLE_MAX characters,
 * with no trailing function word or mark (TRAILING_MARKS); DEVICE_TITLE_EMPTY when nothing is left. A closing quote mark
 * whose opening one the title holds is kept, and so is the bracket that closes a placeholder ("[amount]").
 */
export function deviceTitle(restated: string): string {
  const next = tokens(restated).find((t, i) => i > 0 && t.first);
  let s = (next ? restated.slice(0, next.at) : restated).trim();
  if (s.length > DEVICE_TITLE_MAX) {
    const cut = s.slice(0, DEVICE_TITLE_MAX + 1);
    const space = cut.lastIndexOf(' ');
    s = space > 0 ? cut.slice(0, space) : s.slice(0, DEVICE_TITLE_MAX);
  }
  // A cut can leave a word that only leads into the next one, and a sentence can end in a mark that is not a full stop.
  for (let prev = ''; prev !== s; ) {
    prev = s;
    // the marks one at a time, keeping a closing quote or bracket the title needs
    s = s.trimEnd();
    while (s !== '' && TRAILING_MARKS.test(s.at(-1)!) && !closesKept(s)) s = s.slice(0, -1).trimEnd();
    s = s.replace(TRAILING_FUNCTION_WORD, '');
  }
  return s === '' ? DEVICE_TITLE_EMPTY : s;
}

/**
 * What the device finds wrong with a reading, each with what to tell the model in plain words, quoting nothing it
 * wrote. Empty when it may be kept. A thin reply has nothing to check. `teachable`: the ids the reading may choose.
 * `vocabulary`: the check's vocabulary, so a capitalized word that is an ordinary word is not taken for a name. The title is never a finding: see readingOf.
 */
export function readFindings(r: ReadReply, text: string, teachable: ReadonlySet<string>, vocabulary: Vocabulary): Finding[] {
  if (r.thin) return [];
  const out: Finding[] = [];
  const need = (path: string, value: string, what: string) => {
    if (value === '') out.push(found(path, 'is empty', `is empty; ${what}`));
  };
  need(field('restated'), r.restated, 'restate the situation in a few lines, using only what the text says');
  need(field('hypothetical'), r.hypothetical, 'state one fact of the situation changed');
  if (r.stated.filter((s) => s !== '').length === 0) out.push(found(field('stated'), 'lists no fact', 'lists no fact; list the facts the text states'));
  if (r.counsel.length === 0) out.push(found(field('counsel'), 'gives no question', 'gives no question; give the questions an experienced counsel would ask'));
  r.counsel.forEach((c, i) => {
    const path = field('counsel', i);
    if (c.question === '' || c.why === '') out.push(found(path, 'has an empty question or why', 'has an empty question or why; give both'));
    else if ((c.question.match(/\?/g) ?? []).length !== 1) out.push(found(path, 'is not exactly one question', "is not exactly one question; each item's question asks one thing and ends with a question mark"));
  });
  if (!r.cards.some((c) => teachable.has(c.id))) {
    out.push(found(field('cards'), 'names no habit from the list', 'names no habit from the list; choose the habits from the list that fit this situation'));
  }
  // Nothing the text does not give, wherever the reading says it: what it states about the matter, the counsel
  // questions and why each matters, why each card fits (of the cards kept only: the first six); the hypothetical
  // changes one fact and the model proposes it, labelled so, so it may name a place or a law, a number or a date, but
  // may not use a placeholder the text does not hold.
  const checked: [string, string, { names?: boolean; numbers?: boolean; dates?: boolean }?][] = [
    [field('restated'), r.restated],
    ...r.stated.map((s, i): [string, string] => [field('stated', i), s]),
    ...r.counsel.flatMap((c, i): [string, string][] => [[field('counsel', i), c.question], [field('counsel', i), c.why]]),
    ...keptCards(r, teachable).map((c, i): [string, string] => [field('cards', i), c.why]),
    [field('hypothetical'), r.hypothetical, { names: false, numbers: false, dates: false }],
  ];
  const brought = new Set<string>();
  for (const [path, value, options] of checked) {
    const kind = value === '' ? null : broughtIn(value, text, vocabulary, options);
    const says = kind === 'date' ? 'number' : kind; // a number and a date are told in one line
    if (kind === null || brought.has(`${path} ${says}`)) continue;
    brought.add(`${path} ${says}`);
    if (kind === 'placeholder') out.push(found(path, 'uses a placeholder the text does not hold', BRINGS_IN_PLACEHOLDER));
    else if (kind === 'name') out.push(found(path, 'brings in a name the text does not give', BRINGS_IN_NAME));
    else if (kind === 'contact') out.push(found(path, 'brings in contact details the text does not give', BRINGS_IN_CONTACT));
    else out.push(found(path, 'brings in a number or date the text does not give', BRINGS_IN_FIGURE));
  }
  // No letter from another script that the learner's text does not hold (`otherScriptProblem`), in any of the same parts: once per part.
  const scripted = new Set<string>();
  for (const [path, value] of checked) {
    const script = otherScriptProblem(value, text);
    if (script === null || scripted.has(path)) continue;
    scripted.add(path);
    out.push(found(path, script, script));
  }
  // The mentor's words: never "wrong" or "incorrect", unless the learner's own text uses the word.
  if (!BANNED.test(text)) {
    const read: [string, string][] = [
      [field('restated'), r.restated], ...r.stated.map((s, i): [string, string] => [field('stated', i), s]),
      [field('hypothetical'), r.hypothetical], ...r.counsel.map((c, i): [string, string] => [field('counsel', i), `${c.question} ${c.why}`]),
    ];
    for (const [path, value] of read) if (BANNED.test(value)) out.push(found(path, 'uses "wrong" or "incorrect"', 'uses a word the mentor never says: wrong or incorrect'));
  }
  return out;
}

/** The cards a reading keeps: teachable, each once, the first six. */
function keptCards(r: Pick<ReadReply, 'cards'>, teachable: ReadonlySet<string>): ReadReply['cards'] {
  const seen = new Set<string>();
  return r.cards.filter((c) => teachable.has(c.id) && !seen.has(c.id) && (seen.add(c.id), true)).slice(0, READ_CARDS_MAX);
}

/** The block that tells the model what was wrong with its last reply: each field in plain words, nothing it wrote quoted. */
export function readFeedback(findings: Finding[]): string {
  const lines = findings.map((f) => `- ${fit(`${f.path}: ${f.says}`, FEEDBACK_LINE_MAX)}`);
  return [FEEDBACK_HEAD, ...lines.slice(0, FEEDBACK_MAX)].join('\n');
}

/**
 * A reply the device accepted, as the reading the app keeps: the chosen cards teachable, each once, six at most.
 * A title that fails its checks is replaced by the device's (deviceTitle), never asked for again: a title is not an
 * assessment, so replacing it substitutes nothing a learner is judged on, and a plainer title is cheaper than a call.
 */
function readingOf(r: ReadReply, teachable: ReadonlySet<string>, text: string, vocabulary: Vocabulary): OwnRead {
  if (r.thin) return { thin: true };
  const cards = keptCards(r, teachable);
  return {
    // A title with a letter from another script the text does not hold is replaced as any refused title is.
    thin: false, title: titleKept(r.title, text, vocabulary) && otherScriptProblem(r.title, text) === null ? r.title : deviceTitle(r.restated), restated: r.restated,
    stated: r.stated.filter((s) => s !== ''), counsel: r.counsel, audience: r.audience, sizing: r.sizing,
    hypothetical: r.hypothetical, cards, topic: r.topic ?? null,
  };
}

const unusable = (message: string) => ({ ok: false as const, reason: 'unusable' as const, message });

/**
 * One reading of the learner's text: one structured call, asked again (twice at most) while the device finds a
 * problem, each time told what it was. A reply still refused after the last ask, or one naming no teachable card,
 * is `unusable`. A text of fewer than OWN_READ_MIN_WORDS words is thin at once, and nothing is sent. Nothing is stored.
 */
export async function readOwn(
  p: Provider, catalog: Pick<Catalog, 'index' | 'summary' | 'teachable' | 'topics'>, text: Confirmed, vocabulary: Vocabulary, signal?: AbortSignal,
): Promise<CallResult<OwnRead>> {
  if (wordCount(text) < OWN_READ_MIN_WORDS) return { ok: true, value: { thin: true } };
  const index = cardIndex(catalog, text);
  if (index.length === 0) return unusable('There is no teachable card to choose from.');
  const topics = topicIndex(catalog, text);
  const teachable = new Set(catalog.teachable().map((c) => c.id));
  const parts = partsOf(text, index, topics);
  const lend = loansOf(topics);
  const findings = new WeakMap<ReadReply, Finding[]>();
  const check = (v: ReadReply) => {
    if (!findings.has(v)) findings.set(v, readFindings(v, text, teachable, vocabulary));
    return findings.get(v)!;
  };
  const r = await structuredWithRetry(
    p,
    { purpose: 'read_own', ...assemble(parts, { lend }), schema: ownReadSchema(index.map((e) => e.id), topics.map((e) => e.id)), maxTokens: READ_OWN_MAX_TOKENS, signal },
    (v) => check(v).length > 0,
    (req, v) => ({ ...req, ...assemble({ ...parts, conversation: readFeedback(check(v)) }, { lend }) }),
    undefined,
    (v) => (check(v).some((f) => f.says === OTHER_SCRIPT_PROBLEM) ? 'another script' : 'refused reply'),
  );
  if (!r.ok) return r;
  const problems = check(r.value);
  if (problems.length > 0) return unusable(`The reading could not be kept: ${problems.map((f) => f.problem).join('; ')}`);
  return { ok: true, value: readingOf(r.value, teachable, text, vocabulary) };
}

/**
 * The chain for an own scenario from its reading. E3: its size comes from the situation's sizing — 1, 3 or 6 for a
 * total of 0 to 3, 4 to 7 or 8 to 12 — capped by the level's point cap and by the cards given. The first that many
 * distinct teachable cards, each target's criterion by criterionFor, its reason the model's why cut to 200
 * characters, then orderChain.
 */
export function chainFor(read: Reading, catalog: Pick<Selection, 'teachable' | 'order' | 'index'>, level: Level, habits: HabitRecord[]): Target[] {
  const total = read.sizing.stakes + read.sizing.complexity + read.sizing.reversibility + read.sizing.time;
  const bySizing = total <= 3 ? 1 : total <= 7 ? 3 : 6;
  const cards = new Map(catalog.teachable().map((c) => [c.id, c]));
  const seen = new Set<string>();
  const chosen = read.cards.filter((c) => cards.has(c.id) && !seen.has(c.id) && (seen.add(c.id), true));
  const size = Math.min(bySizing, POINT_CAPS[level], chosen.length);
  const targets = chosen.slice(0, size).map((c) => ({
    habit: c.id,
    criterion: criterionFor(cards.get(c.id)!, habits),
    reason: fit(tidy(c.why), REASON_MAX),
  }));
  return orderChain(targets, catalog);
}
