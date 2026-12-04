import { z } from 'zod';
import { assemble, roomOf } from '@/engine/budget';
import { readReply } from '@/provider/reply-text';
import type { CallResult, Provider, ReplyIssue, StructuredRequest } from '@/provider/types';

/**
 * The shortening call (Task 45): where a writing call's reply parsed and the schema refused it for texts over their limits and for
 * nothing else, the model is shown only those texts of its own reply, each with its field's name, its limit and how much shorter it
 * must be, and is asked for those texts and nothing else. What it returns is put in place whole or not at all, and the whole reply is
 * then read exactly as a fresh reply is read: the schema first (`readReply`), then, in the writing step that called this, every
 * check of the device. The device itself shortens nothing.
 *
 * This is not the step's `repair`. A repair is the device's own mending of a parsed reply (it takes a premise off a question, puts
 * the card's stem in its place) and runs on a reply the schema accepted. A shortening is a MODEL's mending of a reply the schema
 * refused, made by one more call, and the device only puts what came back in its place and asks the same questions of the whole.
 */

/** The two sentences that tell the model what it is doing; the second ("Keep each text's meaning" to "do not add anything.") is the one that does the work. */
export const SHORTEN_INSTRUCTIONS =
  "Some texts of a reply you wrote for a training scenario are longer than they may be. Shorten those texts and nothing else. Keep each text's meaning, and keep its facts, names and figures: cut words; do not write something new and do not add anything. Each text below is given with its field's name, its limit, its length now and the length to write it in.";
/** The shape the reply must take. */
export const SHORTEN_SHAPE =
  'Reply with JSON only, in exactly this shape: { "texts": [ { "field": "<the field\'s name, exactly as given below>", "text": "<the shorter text>" } ] }, with one entry for each text below, in the same order, and no other entry.';
/** The role part of the prompt: nothing else is told to the model before the texts. */
export const SHORTEN_ROLE = `${SHORTEN_INSTRUCTIONS}\n\n${SHORTEN_SHAPE}`;
/** The heading the texts stand under. */
export const SHORTEN_HEADING = 'TEXTS TO SHORTEN';

/**
 * A returned text is held to this and no more here: a text still too long is found by the ordinary check of the whole reply and counted as
 * that. It is the room the prompt itself had for all the texts (the scenario slot with the three slots lent to it): no text the call
 * could be given is longer, so a text the model returns past it is not a shortening of anything.
 */
export const SHORTEN_TEXT_CAP = roomOf('scenario', ['point', 'answer', 'conversation']);
/** The most entries the call's shape takes (a refused reply carries at most `MAX_ISSUES` texts). */
const SHORTEN_ENTRIES_MAX = 12;
/**
 * The room for a shortening reply, in both rounds: the longest prompt holds 8,483 characters of texts and their lines, about 2,830 tokens at three
 * characters each, so a reply that gives them all back unshortened is about 2,900 with its keys; a correct one is about 1,800. A cap is
 * not a charge. Where a model spends its room thinking, or counts characters otherwise, even this may not be enough: a reply cut off is
 * a failed shortening.
 */
export const SHORTEN_MAX_TOKENS = 3200;
/** The most shortening calls made for one refused reply. */
export const MAX_SHORTENINGS = 2;

/** What the call returns: one entry for each text asked for. */
export const ShortenReplySchema = z.object({
  texts: z.array(z.object({ field: z.string().max(200), text: z.string().max(SHORTEN_TEXT_CAP) })).min(1).max(SHORTEN_ENTRIES_MAX),
});
export type ShortenReply = z.infer<typeof ShortenReplySchema>;

/**
 * The margin a shortening is asked for under the limit, in sixths: a text is asked for at five sixths of its limit. A model cannot count
 * characters, so a text asked for exactly at the limit lands over it about as often as under; five sixths leaves it room to miss.
 */
export const TARGET_SIXTHS = 5;

/** The length a shortened text is asked for under its limit: the limit's five sixths, rounded down to a multiple of 10. */
export const targetOf = (limit: number): number => Math.floor((limit * TARGET_SIXTHS) / 6 / 10) * 10;

/** A length in characters said in words: the characters over 6.5 (taken as twice the characters over 13, so that it is exact), rounded down to a multiple of 5, and at least 5. Used by the shortening call and beside the limits of the writing prompts. */
export const wordsOf = (characters: number): number => Math.max(5, Math.floor((characters * 2) / 13 / 5) * 5);

/** One text to shorten: where it is in the reply, how the model is told its name, its limit, its length as the schema checked it, and the text as written. */
export interface ShortenItem { path: string; field: string; limit: number; length: number; text: string }

/** The block of one text, as the prompt tells it. */
export const shortenBlock = (i: ShortenItem): string => {
  const target = targetOf(i.limit);
  return `- field: ${i.field}. Limit: ${i.limit} characters. This is ${i.length}. Write it in at most ${target} characters (about ${wordsOf(target)} words).\n${i.text}`;
};

/**
 * The prompt: the role, and under its heading one block for each text, in the order given. Nothing else is sent. The texts stand in the
 * scenario slot and borrow the room of the three slots this prompt leaves empty; throws `BudgetError` where they do not fit.
 */
export function shortenPrompt(items: readonly ShortenItem[]): { system: string; user: string } {
  return assemble(
    { role: SHORTEN_ROLE, scenario: items.map(shortenBlock).join('\n') },
    { lend: { to: 'scenario', from: ['point', 'answer', 'conversation'] }, headings: { scenario: SHORTEN_HEADING } },
  );
}

/** A path of a reply (dot-separated names and list places) read in a parsed value: the value there, or undefined where there is none or the path is unreadable. */
function valueAt(root: unknown, path: string): unknown {
  let at: unknown = root;
  for (const k of path.split('.')) {
    if (k === '*' || at === null || typeof at !== 'object' || !Object.prototype.hasOwnProperty.call(at, k)) return undefined;
    at = (at as Record<string, unknown>)[k];
  }
  return at;
}

/** The text at a path of a parsed reply, as the model wrote it; null where there is none. */
export function textAt(root: unknown, path: string): string | null {
  const v = valueAt(root, path);
  return typeof v === 'string' ? v : null;
}

/** A copy of the reply with the text at each item's path replaced. The reply given is left as it was. */
function put(root: unknown, items: readonly ShortenItem[], texts: readonly string[]): unknown {
  const copy = structuredClone(root);
  items.forEach((item, n) => {
    const keys = item.path.split('.');
    const last = keys.pop()!;
    const parent = keys.length === 0 ? copy : valueAt(copy, keys.join('.'));
    (parent as Record<string, unknown>)[last] = texts[n];
  });
  return copy;
}

/**
 * The texts a shortening call returned, put in place, or null: all or nothing. The reply must hold one entry for each text asked for,
 * in the order asked, each named exactly as it was given; a field not asked for, a text missing, one twice, or another order is a
 * shortening that failed and none of it is used.
 */
export function placeTexts(reply: unknown, items: readonly ShortenItem[], got: ShortenReply): unknown | null {
  if (got.texts.length !== items.length) return null;  if (!items.every((item, n) => got.texts[n].field === item.field)) return null;
  return put(reply, items, got.texts.map((t) => t.text));
}

/**
 * What the shortening of one refused reply came to, kept on the attempt that called for it: counts and booleans, never a text.
 * `calls`: shortening calls made (at most `MAX_SHORTENINGS`); `failed`: those whose texts were not used (not in the shape, or not
 * the texts asked for, or the call itself failed); `within`: the call (1 or 2) after which the reply was within its limits; `fell`: the
 * reply was not mended and goes on to the fresh ask; `ms`: the time the calls took. Each call is one request. Nothing here says whether
 * the mended reply then passed the device's checks: that is the attempt's own `ok` and `problems`, from the one check every reply gets.
 */
export interface Shortening { calls: number; failed: number; within?: 1 | 2; fell?: true; ms: number }

/** The failed result of a call whose reply the schema refused, as it comes to the caller. */
type Refused = Extract<CallResult<unknown>, { ok: false }>;

/**
 * Where the texts to ask about are, from the issues of a refusal and the reply as written: null where they cannot be told apart or
 * found (a path the issues could not name, two texts of the same name, a text that is not there).
 */
export type Describe = (issues: readonly ReplyIssue[], reply: unknown) => ShortenItem[] | null;

/**
 * Mends a reply the provider refused for length alone (`first`, which carries the parsed reply). Up to `MAX_SHORTENINGS` shortening
 * calls, each on the reply as it then stands: after a call that failed, the reply it was made on; after one that put texts in place and
 * left the reply refused for length alone again, that mended reply. Returns, as the result of the writing call it follows:
 * - the reply read by the schema, when the texts put in place bring it within every limit;
 * - the unusable result of the schema's refusal, without the parsed reply, when the mended reply is refused for anything besides
 *   length (the retry loop asks again as it does for such a fault in a fresh reply);
 * - the unusable result of the reply as it stands, with the parsed reply, when two calls have not mended it (the fresh ask follows);
 * - a failure of the call itself that is not a reply that could not be used (cancelled, the ceiling, auth, network, a provider error,
 *   a timeout), as the writing call's own failure would be, without any parsed reply: the step then fails with the provider's reason.
 * Nothing else is done with the reply as written: the mended reply is read by the schema here and, in the writing step, checked once by
 * the device like any reply. Each shortening call is ONE request to the provider (`p.structured`, no retry wrapper: the second call of
 * the two is the retry, sent with `afterTruncation` after a cut-off reply); the provider reads its reply by the one fence rule, and in
 * a run the ceiling counts it, as for any call.
 */
export async function shortenReply<T>(
  p: Provider,
  req: Pick<StructuredRequest<T>, 'schema' | 'signal' | 'timeoutMs'>,
  first: Refused & { refusedForLength: unknown },
  describe: Describe,
): Promise<{ result: CallResult<T>; report: Shortening }> {
  const report: Shortening = { calls: 0, failed: 0, ms: 0 };
  let reply: unknown = first.refusedForLength;
  let issues: readonly ReplyIssue[] = first.issues ?? [];
  let cutOff = false;
  const standing = (): CallResult<T> => ({ ...first, issues: [...issues], refusedForLength: reply });
  for (let round = 1; round <= MAX_SHORTENINGS; round++) {
    if (req.signal?.aborted) return { result: { ok: false, reason: 'cancelled', message: 'the call was cancelled' }, report };
    const items = describe(issues, reply);
    if (items === null || items.length === 0) break;
    let prompt: { system: string; user: string };
    try {
      prompt = shortenPrompt(items);
    } catch {
      // The texts do not fit the prompt's room: no call is made, and the reply goes on to the fresh ask.
      break;
    }
    const start = Date.now();
    const result: CallResult<ShortenReply> = await p.structured<ShortenReply>({
      purpose: 'shorten', ...prompt, schema: ShortenReplySchema, maxTokens: SHORTEN_MAX_TOKENS,
      // After a cut-off reply the second call says so: only the Anthropic provider reads it (more room for thinking); Ollama and the runner's cloud client ignore it, and the room above is the same for both rounds.
      ...(cutOff ? { afterTruncation: true } : {}),
      ...(req.signal ? { signal: req.signal } : {}), ...(req.timeoutMs ? { timeoutMs: req.timeoutMs } : {}),
    });
    report.ms += Date.now() - start;
    if (!result.ok) {
      // The parsed reply a refusal of this call's own shape may carry is the model's shortened texts: it goes no further.
      const { refusedForLength: _texts, ...got } = result;
      // A call the ceiling or the signal stopped was not made: it is not counted.
      if (got.reason !== 'cancelled') { report.calls++; report.failed++; }
      // A failure that is not a reply that could not be used is the writing call's own failure, with the provider's reason.
      if (got.reason !== 'unusable' && got.reason !== 'truncated') return { result: got, report };
      cutOff = got.reason === 'truncated';
      continue;
    }
    report.calls++;
    cutOff = false;
    const got = result;
    const placed = placeTexts(reply, items, got.value);
    if (placed === null) {
      report.failed++;
      continue;
    }
    // Read exactly as a fresh reply is: as JSON text, by the schema of the writing call.
    const read = readReply(JSON.stringify(placed), req.schema);
    if (read.ok) return { result: { ok: true, value: read.value }, report: { ...report, within: round as 1 | 2 } };
    if (!read.parsed) break;
    reply = read.refusedForLength !== undefined ? read.refusedForLength : placed;
    issues = read.issues;
    if (read.refusedForLength === undefined) {
      // Refused for something besides length, which is asked for again as a fresh reply with that fault is. Within its limits where
      // no text of it is over one; where one is, it is not within, and it fell.
      const { refusedForLength: _gone, ...rest } = first;
      const within = !issues.some((i) => i.code === 'too_big');
      return { result: { ...rest, issues: [...issues] }, report: within ? { ...report, within: round as 1 | 2 } : { ...report, fell: true } };
    }
  }
  return { result: standing(), report: { ...report, fell: true } };
}
