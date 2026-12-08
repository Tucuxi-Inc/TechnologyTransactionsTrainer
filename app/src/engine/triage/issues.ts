// The mentor's hidden reading of a document (draft triage, Task 7; spec §6.4): one call per chunk of the document, in the background,
// noting the areas it sees in each passage and which of the counsel's questions (or the agreement's areas) a passage answers, with the
// quote that answers it. Every quote is held to its own section; a refused area or answer is dropped on its own, and the model is asked
// again only when every area in a reply is refused. The silences, the topics nothing answered, are found on the device by comparing
// lists, with no call. The reading coaches; it is never shown as a finding and never put on the list. Engine code: it imports no UI.
import { z } from 'zod';
import { assemble, CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import type { Finding } from '@/engine/generate-checks';
import { tidy } from '@/engine/generate-shape';
import type { Vocabulary } from '@/engine/own/identify';
import { BRINGS_IN_CONTACT, BRINGS_IN_FIGURE, BRINGS_IN_NAME, BRINGS_IN_PLACEHOLDER, broughtIn } from '@/engine/own/read';
import { findQuote, words } from '@/engine/quote';
import type { CallResult, Provider, ReAskReason } from '@/provider/types';
import { retryWithFindings, triageFinding } from './checks';
import { assertCleared, type Cleared } from './consent';
import { chunkSections, inDocument, QUOTE_MAX, quoteFromSelection, type DocQuote, type DocSection } from './sections';
import { DRAFT_TOPICS, kindsFor, lensTopics, PRODUCT_TOPICS, TOPIC_GLOSSES, topicsFor, type Topic } from './topics';
import type { HiddenArea, Triage } from './types';

export const AREAS_PER_CHUNK_MAX = 6;
/** The most characters of an area's `why`. */
const WHY_MAX = 300;
/**
 * The most passages (answer items) one topic's answer may take in a chunk's reply: the prompt's limit. The prompt asks for as few as
 * state the answer in full.
 */
export const PARTS_PER_TOPIC_MAX = 3;
/** `SAYS_MAX`'s value, named here so the reply sizes above can read it. */
const SAYS_MAX_CHARS = 80;
/**
 * The schema's cap on a chunk's answer items for a lens of `topicCount` topics: every topic at its most parts, so it is never below what
 * the prompt allows, and a reply that keeps to the prompt is never refused whole for its count. A product reply may hold 24 × 3 = 72
 * items, a draft's 11 × 3 = 33.
 */
export const answersCap = (topicCount: number): number => topicCount * PARTS_PER_TOPIC_MAX;
/** One area's characters at full length: its quote and why, and up to 80 more for its keys, ids and punctuation. */
const AREA_CHARS = QUOTE_MAX + WHY_MAX + 80;
/** One answer item's characters at full length: its quote and `says` (each held to QUOTE_MAX), and up to 80 more. */
const ANSWER_CHARS = QUOTE_MAX + QUOTE_MAX + 80;
/**
 * The size of one chunk's reply at full length, for the larger lens: 6 areas × 680 characters (4,080) and 72 answer items × 680
 * characters (48,960) is 53,040 characters; at CHARS_PER_TOKEN (3) that is 17,680 tokens. Each answer gives `says`, a few words copied
 * from its quote (asked for at up to SAYS_MAX characters, held to QUOTE_MAX). A real reply is far shorter; this is the ceiling.
 */
export const READ_ISSUES_MAX_TOKENS = Math.ceil(
  (AREAS_PER_CHUNK_MAX * AREA_CHARS + answersCap(Math.max(PRODUCT_TOPICS.length, DRAFT_TOPICS.length)) * ANSWER_CHARS) / CHARS_PER_TOKEN,
);
/**
 * The size of a reply that keeps to the prompt's own limits, for the larger lens: every area the prompt allows, 6 × 680 characters
 * (4,080), and one answer item per topic, as the prompt asks for "as few passages as state it in full", each at its quote's limit and
 * `says` at the length the prompt asks: 24 × (300 + 80 + 80) = 11,040 characters. 15,120 characters at CHARS_PER_TOKEN (3) is 5,040
 * tokens, against READ_ISSUES_MAX_TOKENS' 17,680. Ollama sizes its reply by it (`replyTokens`: 5,040 + 1,024 headroom on the first ask,
 * 10,080 + 1,024 on the one re-ask after a cut-off reply), so a runaway reply is cut off and re-asked instead of running to the call's
 * timeout; the parse cap and Anthropic's ceiling stay at READ_ISSUES_MAX_TOKENS. The replies measured were at most 763 output tokens.
 */
export const READ_ISSUES_EXPECTED_TOKENS = Math.ceil(
  (AREAS_PER_CHUNK_MAX * AREA_CHARS + Math.max(PRODUCT_TOPICS.length, DRAFT_TOPICS.length) * (QUOTE_MAX + SAYS_MAX_CHARS + 80)) / CHARS_PER_TOKEN,
);
/**
 * The length the prompt asks an answer's `says` to keep within: guidance only. The schema holds `says` to QUOTE_MAX, the most its quote
 * can be, since `says` must be words of its quote; one long `says` then never refuses the whole reply.
 */
export const SAYS_MAX = SAYS_MAX_CHARS;
/** The id a typed question's one chunk goes by: the question is its only section. */
export const QUESTION_SECTION = 'question';

export interface IssuesReply {
  areas: { section: string; kind: string; quote: string; why: string }[];
  /**
   * `says`: the answer in a few words, copied from the quote. It is checked on the device and then dropped: it is part of the hidden
   * reading's reply only, and is never kept, stored, shown, listed, exported or sent in a later prompt.
   */
  answers: { topic: string; section: string; quote: string; says: string }[];
}

const said = (max: number) => z.string().overwrite(tidy).max(max);
const oneOf = (xs: readonly string[]) => z.enum(xs as [string, ...string[]]);

/** The reply's shape: a section an id of the chunk, a kind an area of the lens, a topic a question of the lens, and the caps the prompt states. */
export function issuesSchema(sectionIds: readonly string[], kinds: readonly string[], topicIds: readonly string[]): z.ZodType<IssuesReply> {
  return z.object({
    areas: z.array(z.object({ section: oneOf(sectionIds), kind: oneOf(kinds), quote: said(QUOTE_MAX), why: said(WHY_MAX) })).max(AREAS_PER_CHUNK_MAX),
    answers: z.array(z.object({ topic: oneOf(topicIds), section: oneOf(sectionIds), quote: said(QUOTE_MAX), says: said(QUOTE_MAX) })).max(answersCap(topicIds.length)),
  }) as z.ZodType<IssuesReply>;
}

// ---- The chunks ----

/**
 * The chunks the hidden reading goes through, in order: an uploaded document's sections packed by `chunkSections` (a long section's
 * parts carry ids like `s13a`), or a typed question as one chunk whose one section is the question itself.
 */
export function issueChunks(t: Pick<Triage, 'source'>): DocSection[][] {
  if ('question' in t.source) {
    const q = t.source.question;
    return [[{ id: QUESTION_SECTION, number: null, heading: '', text: q, start: 0, end: q.length }]];
  }
  return chunkSections(t.source.sections);
}

/** The first chunk not yet read, so a resumed triage goes on where it stopped; null once every chunk is past (read or skipped). */
export function nextChunk(t: Triage): number | null {
  const at = t.hidden.chunksRead;
  return at < issueChunks(t).length ? at : null;
}

// ---- The prompt ----

const ROLE_HEAD = [
  'You read part of a document a lawyer uploaded (or the question they typed), so an app can coach them as they look for its issues. The lawyer never sees your reply, and the app checks it. The text is under SCENARIO, each section after its [id].',
  'Never invent a name, number or date the text does not give. State no legal conclusion.',
  'Reply with JSON only, in exactly this shape:',
  `{ "areas": [{ "section": "<id>", "kind": "<an area below>", "quote": "<at most ${QUOTE_MAX} characters>", "why": "<at most ${WHY_MAX} characters>" }, up to ${AREAS_PER_CHUNK_MAX}],`,
  `  "answers": [{ "topic": "<a topic id below>", "section": "<id>", "quote": "<at most ${QUOTE_MAX} characters>", "says": "<at most ${SAYS_MAX} characters>" }, at most ${PARTS_PER_TOPIC_MAX} per topic] }`,
  '- "areas": passages that raise an issue worth a lawyer\'s attention: the section, its area, its words, and in one sentence why it matters.',
  '- "answers": the topics below whose question the text here answers. Answer a topic only when the passages quoted, taken together, state the answer in full; anything implied, inferred or partial leaves the question open: leave that topic out. Assume nothing the text does not state. When unsure, leave the topic out.',
  '  For each topic answered, one item per passage the answer takes, as few passages as state it in full: the section, that passage\'s words, and under "says" what that passage states, in a few words copied from those words.',
  'Copy every quote word for word from its own section, several words long.',
].join('\n');

/**
 * The role's room: its own with the card's lent to it. The hidden reading has no card, and its role carries the definition of an answer
 * and every topic of the lens as a question, which its own room cannot hold. The text is printed once, as the role.
 */
const ROLE_LEND = { lend: { to: 'role', from: ['card'] } } as const;

/** The prompt's role: what to do, the shape, the lens's areas, and every topic of the lens with its gloss, whatever the context. */
function roleFor(t: Pick<Triage, 'kind'>): string {
  const topics = lensTopics(t).map((x) => `- ${x.id}: ${TOPIC_GLOSSES[x.id] ?? x.id}`);
  return [ROLE_HEAD, `Areas: ${kindsFor(t).join(', ')}.`, 'Topics:', ...topics, 'Use United States spelling.'].join('\n');
}

/** The scenario slot: the chunk's sections, each its id then its text, and nothing else of the document. */
const scenarioOf = (chunk: readonly DocSection[]): string => chunk.map((s) => `[${s.id}]\n${s.text}`).join('\n');

// ---- The device's checks ----

const WHY = new WeakMap<Finding, ReAskReason>();
const finding = (why: ReAskReason, path: string, problem: string, says: string): Finding => {
  const f = triageFinding(path, problem, says);
  WHY.set(f, why);
  return f;
};
/** The re-ask's word: the first finding's. */
const wordOf = (fs: Finding[]): ReAskReason => (fs.length > 0 ? (WHY.get(fs[0]) ?? 'refused reply') : 'refused reply');
const field = (name: string, i: number) => `"${name}", item ${i + 1}`;

const BROUGHT_IN: Record<NonNullable<ReturnType<typeof broughtIn>>, [ReAskReason, string]> = {
  name: ['brings in a name', BRINGS_IN_NAME],
  number: ['brings in a figure', BRINGS_IN_FIGURE],
  date: ['brings in a figure', BRINGS_IN_FIGURE],
  placeholder: ['brings in a placeholder', BRINGS_IN_PLACEHOLDER],
  contact: ['brings in a contact', BRINGS_IN_CONTACT],
};

/** Where a quote stands in a section's text, by `findQuote`: only when every one of its words is found there, in order, together. */
function spanIn(quote: string, text: string): { start: number; end: number; text: string } | null {
  const span = findQuote(quote, [text]);
  if (span === null || words(span.text).length !== words(quote).length) return null;
  return span;
}

const notInSection = (path: string) =>
  finding('quote not found', path, 'quotes words not in its section',
    "quotes words that are not in its section's text; copy the words exactly from the section you name, or leave the item out");

/**
 * Words that deny what a passage states: a `says` that drops one states the opposite ("data is not shared" read as "data is shared",
 * "shared with no-one" as "shared"). Each must be kept wherever the quote holds it, inside a hyphened compound too. As `words()` reads
 * them: lower case with apostrophes dropped, so "can't" is "cant"; "may not" and the like are caught by "not". "non" written apart
 * ("non transferable") is here; hyphened ("non-transferable") it is a prefix (`HYPHEN_NEGATING_PREFIXES`) and binds its compound only.
 */
export const NEGATING_WORDS: ReadonlySet<string> = new Set([
  'not', 'no', 'never', 'without', 'nor', 'none', 'neither', 'nothing', 'nobody', 'nowhere', 'non',
  'cannot', 'cant', 'wont', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'werent', 'hasnt', 'havent', 'hadnt', 'shouldnt',
  'wouldnt', 'couldnt', 'mustnt', 'neednt', 'shant',
]);

/**
 * Words that narrow or condition what a passage states without denying it: a `says` that drops one states more than its passage does
 * ("used only for repairs" as "used for repairs", "if the driver agrees" as a plain yes). "but" turns a statement ("shared, but only with
 * staff"), "just" narrows one ("just for repairs"). Each must be kept wherever the quote holds it, except inside a hyphened compound,
 * where it binds only the compound ("just-in-time" may go whole).
 */
export const NARROWING_WORDS: ReadonlySet<string> = new Set([
  'only', 'unless', 'except', 'excluding', 'solely', 'exclusively', 'merely', 'until', 'if', 'but', 'just',
]);

/** Every limiting word, of both classes. Words that limit only in a phrase ("subject to") are in `LIMITING_PHRASES`, not here. */
export const LIMITING_WORDS: ReadonlySet<string> = new Set([...NEGATING_WORDS, ...NARROWING_WORDS]);

/** Phrases that limit only as a whole, as `words()` reads them; every word of the phrase counts as limiting where the phrase occurs. */
export const LIMITING_PHRASES: readonly (readonly string[])[] = [
  ['subject', 'to'], ['other', 'than'], ['limited', 'to'], ['provided', 'that'],
];

/**
 * Negating prefixes that `words()` reads as a word of their own when written with a hyphen ("non-transferable", "un-redacted",
 * "dis-allowed"). Each limits only where the quote writes it hyphened to the next word. "in-", "im-", "il-" and "ir-" are not here: a
 * hyphened "in-" is almost always locative in product writing ("in-app", "in-house", "just-in-time"), and the negating forms are written
 * as one word ("ineligible"), which `says` must keep whole anyway.
 */
export const HYPHEN_NEGATING_PREFIXES: ReadonlySet<string> = new Set(['non', 'un', 'dis']);

/** A hyphen (or a Unicode hyphen) and nothing else between two words. */
const HYPHEN_JOIN = /^[-\u2010\u2011]$/;

/** For each of the quote's words (as `words()` reads it), whether it is hyphened to the next: the words of one hyphened compound. */
export function hyphenJoined(quote: string): boolean[] {
  const q = words(quote);
  return q.map((w, i) => i + 1 < q.length && HYPHEN_JOIN.test(quote.slice(w.end, q[i + 1].start)));
}

/**
 * How each of the quote's words (as `words()` reads it) limits: 'must', kept wherever it stands (a negating word, or any other limiting
 * word outside a hyphened compound); 'compound', kept when `says` keeps another word of its hyphened compound (a hyphened negating
 * prefix, or a narrowing word or phrase word inside a compound); 'free', not limiting.
 */
export function limitKinds(quote: string): ('must' | 'compound' | 'free')[] {
  const q = words(quote);
  const joined = hyphenJoined(quote);
  const inCompound = (i: number) => joined[i] || (i > 0 && joined[i - 1]);
  const narrowing = q.map((w) => NARROWING_WORDS.has(w.word));
  for (const ph of LIMITING_PHRASES) {
    for (let i = 0; i + ph.length <= q.length; i++) {
      if (ph.every((w, k) => q[i + k].word === w)) for (let k = 0; k < ph.length; k++) narrowing[i + k] = true;
    }
  }
  return q.map((w, i) => {
    if (joined[i] && HYPHEN_NEGATING_PREFIXES.has(w.word)) return 'compound';
    if (NEGATING_WORDS.has(w.word)) return 'must';
    if (narrowing[i]) return inCompound(i) ? 'compound' : 'must';
    return 'free';
  });
}

/** Which of the quote's words are limiting, of either kind (`limitKinds`). */
export function limitingPositions(quote: string): boolean[] {
  return limitKinds(quote).map((k) => k !== 'free');
}

/**
 * Whether `says` is traced to `quote`: every word of `says` (as `words()` reads it) is a word of the quote, in the same order; words may
 * be left out, but no limiting word (`limitingPositions`) anywhere in the quote may be: each place the quote holds one, `says` keeps it.
 * The whole quote is read, not the stretch `says` spans or its clause, because the condition is "no limiting word left out of the quote"
 * (a negation after the stretch, "kept for a year unless deleted", or before a colon, "shall not: (a) sell photos", limits the stretch
 * too). A quote that says "not" twice needs both kept.
 *
 * A negating word is kept everywhere, inside a hyphened compound too ("shared" from "shared with no-one" is refused). A hyphened
 * negating prefix, and a narrowing word or phrase inside a compound ("non-transferable", "just-in-time"), binds only the compound: it
 * must be kept when `says` keeps any other word of that compound ("transferable" alone is refused), and may go with the whole compound
 * ("a licence" from "a non-transferable licence" states nothing the passage does not). Every alignment of `says` to the quote is searched, so a word that
 * occurs both inside and outside a compound is laid where it can go.
 */
export function tracedIn(says: string, quote: string): boolean {
  const n = words(says).map((w) => w.word);
  const q = words(quote).map((w) => w.word);
  const kinds = limitKinds(quote);
  const joined = hyphenJoined(quote);
  if (n.length === 0) return false;
  // A state: says words laid so far (j); in the current compound, whether a limiting place was left out (dropped) and another word kept (kept).
  const key = (j: number, dropped: boolean, kept: boolean) => j * 4 + (dropped ? 2 : 0) + (kept ? 1 : 0);
  let states = new Set<number>([key(0, false, false)]);
  for (let i = 0; i < q.length; i++) {
    const inCompound = joined[i] || (i > 0 && joined[i - 1]);
    const next = new Set<number>();
    for (const s of states) {
      const j = s >> 2;
      const dropped = (s & 2) !== 0;
      const kept = (s & 1) !== 0;
      if (j < n.length && n[j] === q[i]) next.add(key(j + 1, dropped, kept || (inCompound && kinds[i] === 'free')));
      if (kinds[i] === 'free') next.add(key(j, dropped, kept));
      else if (kinds[i] === 'compound') next.add(key(j, true, kept));
    }
    states = next;
    if (!joined[i]) {
      // The compound (if any) ends here: refused if it kept a word and left out a limiting one; then nothing carries over.
      const ended = new Set<number>();
      for (const s of states) if ((s & 3) !== 3) ended.add(s & ~3);
      states = ended;
    }
  }
  return states.has(key(n.length, false, false));
}

/** Whether `n` is a subsequence of `h`: each of its words found in `h`, in its order (not necessarily together). */
function inOrder(n: readonly string[], h: readonly string[]): boolean {
  let at = 0;
  for (const w of h) if (at < n.length && w === n[at]) at++;
  return at === n.length;
}

/**
 * Whether `says` only restates the topic's question: its words all come in the question (its gloss), or in the topic's id, in that
 * text's own order. A statement that reorders the question's words ("children can use it" for "Can children use it?") is not an echo.
 */
function onlyTheQuestion(says: string, topic: string): boolean {
  const n = words(says).map((w) => w.word);
  const of = (text: string) => words(text).map((w) => w.word);
  return inOrder(n, of(TOPIC_GLOSSES[topic] ?? '')) || inOrder(n, of(topic.replace(/_/g, ' ')));
}

/** Why the device refuses an answer: its quote, then its `says`. */
export const ANSWER_REFUSALS = ['quote not found', 'says empty', 'echo', 'not traced'] as const;
export type AnswerRefusal = (typeof ANSWER_REFUSALS)[number];

/** The reasons an answer is refused, given the section it names (undefined when the chunk has none by that id); empty when it may be kept. */
export function answerRefusals(a: IssuesReply['answers'][number], section: Pick<DocSection, 'text'> | undefined): AnswerRefusal[] {
  const out: AnswerRefusal[] = [];
  if (section === undefined || spanIn(a.quote, section.text) === null) out.push('quote not found');
  if (words(a.says).length === 0) out.push('says empty');
  else if (onlyTheQuestion(a.says, a.topic)) out.push('echo');
  else if (!tracedIn(a.says, a.quote)) out.push('not traced');
  return out;
}

/**
 * The findings on an answer's `says`, none naming the model's own words (a re-ask carries a finding's text, and `says` is never sent
 * on): it states something; it is more than the question's own words; and it is traced to its own quote (`tracedIn`: the quote's words
 * in order, dropping no limiting word), so it can be traced to the passage the answer cites. A refused answer is dropped on its own, as one whose quote is refused is.
 */
const SAYS_FINDING: Record<Exclude<AnswerRefusal, 'quote not found'>, (path: string) => Finding> = {
  'says empty': (path) => finding('refused reply', path, '"says" states nothing',
    '"says" is empty; give the answer in a few words copied from the quote, or leave the item out'),
  echo: (path) => finding('refused reply', path, '"says" only repeats the question',
    '"says" only repeats the question; a passage that raises a question does not answer it, so leave the item out'),
  'not traced': (path) => finding('quote not found', path, '"says" is not words of its quote',
    '"says" is not words of the quote in its order, or leaves out a word of the quote such as "not", "only", "if" or the "non" of "non-"; copy the answer\'s words from the quote, or leave the item out'),
};

/** The findings on each area, by its index; and on each answer. */
function findingsOf(r: IssuesReply, chunk: readonly DocSection[], v: Vocabulary): { areas: Finding[][]; answers: Finding[][] } {
  const byId = new Map(chunk.map((s) => [s.id, s]));
  const chunkText = chunk.map((s) => s.text).join('\n');
  const areas = r.areas.map((a, i) => {
    const path = field('areas', i);
    const out: Finding[] = [];
    const s = byId.get(a.section);
    if (s === undefined || spanIn(a.quote, s.text) === null) out.push(notInSection(path));
    const kind = broughtIn(a.why, chunkText, v);
    if (kind !== null) {
      const [why, says] = BROUGHT_IN[kind];
      out.push(finding(why, path, `brings in a ${kind} the text does not give`, `"why" ${says}`));
    }
    return out;
  });
  const answers = r.answers.map((a, i) => {
    const path = field('answers', i);
    return answerRefusals(a, byId.get(a.section)).map((why) => (why === 'quote not found' ? notInSection(path) : SAYS_FINDING[why](path)));
  });
  return { areas, answers };
}

/**
 * What the device finds wrong with a chunk's reply, each with what to tell the model; empty when every item may be kept.
 * - Every quote, an area's or an answer's, is found in its own section's text, every word, in order and together (`findQuote`).
 * - No area's `why` brings in a name, figure or date the chunk lacks (`broughtIn`).
 * - Every answer's `says` states something, does not restate the question in its order, and is traced to its quote (`tracedIn`; `answerRefusals`).
 */
export function issuesFindings(reply: IssuesReply, chunk: readonly DocSection[], v: Vocabulary): Finding[] {
  const f = findingsOf(reply, chunk, v);
  return [...f.areas.flat(), ...f.answers.flat()];
}

// ---- The call ----

const unusable = (message: string) => ({ ok: false as const, reason: 'unusable' as const, message });

/** The parent section's id of a chunk part (`s13a` → `s13`); any other id (a whole section's, or `question`) as it is. */
const parentOf = (id: string) => id.replace(/^(s\d+)[a-z]+$/, '$1');

/**
 * One chunk of the hidden reading: one structured call carrying only that chunk's sections and every topic of the lens. A refused area
 * or answer is dropped on its own; the model is asked again (twice at most), told what was wrong, only when every area of a reply is
 * refused, and a reply still so after the last ask is `unusable` (the caller then skips the chunk). The clearance is checked before
 * anything is sent. Kept: the areas, each `c<chunk>-<its place in the reply, from 1>` with its section's own id (a part's parent); and
 * for each topic not already answered whose every part in this reply passes (every item of the reply for that topic is one part of its
 * answer), its first part, as a quote of the document at its own place (for a question, the question's own words); one refused part
 * leaves the topic open. Parts never combine across chunks. An answer's `says` is checked and then dropped with the reply: it is in
 * nothing returned. Nothing is stored.
 */
export async function readIssuesChunk(
  p: Provider, cleared: Cleared, t: Triage, chunkIndex: number, v: Vocabulary, signal?: AbortSignal,
): Promise<CallResult<{ areas: HiddenArea[]; answered: Record<string, DocQuote | string> }>> {
  assertCleared(cleared, p, t.id);
  const chunks = issueChunks(t);
  const chunk = chunks[chunkIndex];
  if (!Number.isInteger(chunkIndex) || chunk === undefined) return unusable('There is no such chunk to read.');
  const scenario = scenarioOf(chunk);
  if (scenario.length > SLOTS.scenario * CHARS_PER_TOKEN) return unusable('The chunk is too long to send.');
  const parts = { role: roleFor(t), scenario };
  const schema = issuesSchema(chunk.map((s) => s.id), kindsFor(t), lensTopics(t).map((x) => x.id));
  const r = await retryWithFindings(
    p,
    { purpose: 'read_issues', ...assemble(parts, ROLE_LEND), schema, maxTokens: READ_ISSUES_MAX_TOKENS, expectedTokens: READ_ISSUES_EXPECTED_TOKENS, signal },
    parts,
    (reply) => {
      const f = findingsOf(reply, chunk, v);
      const allRefused = f.areas.length > 0 && f.areas.every((x) => x.length > 0);
      return allRefused ? [...f.areas.flat(), ...f.answers.flat()] : [];
    },
    wordOf,
    ROLE_LEND,
  );
  if (!r.ok) return r;

  const f = findingsOf(r.value, chunk, v);
  const areas: HiddenArea[] = [];
  r.value.areas.forEach((a, i) => {
    if (f.areas[i].length === 0) areas.push({ id: `c${chunkIndex}-${i + 1}`, section: parentOf(a.section), kind: a.kind, quote: a.quote, why: a.why });
  });

  // An answer's parts: every item of this reply for its topic. Parts combine only within this chunk's reply.
  const byTopic = new Map<string, number[]>();
  r.value.answers.forEach((a, i) => byTopic.set(a.topic, [...(byTopic.get(a.topic) ?? []), i]));
  const answered: Record<string, DocQuote | string> = {};
  for (const [topic, items] of byTopic) {
    if (Object.hasOwn(t.hidden.answered, topic)) continue;
    const held = items.map((i) => heldQuote(t, chunk, r.value.answers[i], f.answers[i]));
    // Every part must pass, or the topic stays open; the answer is kept as its first part's quote.
    if (held.every((q) => q !== null)) answered[topic] = held[0]!;
  }
  return { ok: true, value: { areas, answered } };
}

/**
 * One part of an answer as the triage keeps it: a quote of the document at its own place (for a question, the question's own words);
 * null when the device refused the part or its quote cannot be held to the document.
 */
function heldQuote(t: Triage, chunk: readonly DocSection[], a: IssuesReply['answers'][number], findings: Finding[]): DocQuote | string | null {
  if (findings.length > 0) return null;
  const s = chunk.find((x) => x.id === a.section)!;
  const span = spanIn(a.quote, s.text)!;
  if ('question' in t.source) return span.text;
  const { docText, sections } = t.source;
  const q = quoteFromSelection(docText, sections, s.start + span.start, s.start + span.end);
  return !('refused' in q) && inDocument(docText, sections, q) ? q : null;
}

// ---- The silences ----

/**
 * The topics that matter for this triage's context and that no read passage answered, in the list's order: worked out on the device,
 * with no call, each time it is asked, so a context changed later changes them. None until every chunk is read, and none at all when a
 * chunk was skipped, so a silence is never claimed from a partial reading.
 */
export function silences(t: Triage): Topic[] {
  const h = t.hidden;
  if (h.chunksTotal === 0 || h.chunksRead < h.chunksTotal || h.skipped.length > 0) return [];
  return topicsFor(t).filter((x) => !Object.hasOwn(h.answered, x.id));
}
