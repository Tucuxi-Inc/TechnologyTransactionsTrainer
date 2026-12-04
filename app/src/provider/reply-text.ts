import { z } from 'zod';
import type { ReplyIssue } from './types';

/** The most issues one refused reply carries. */
export const MAX_ISSUES = 12;

/** Text as the app's schemas check and keep it: no white space at either end, each inner run of it one space. */
export const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

const FENCE = '```';
/** The language word of an opening fence: nothing, or a word of these characters, then blanks; nothing else on that line. */
const OPENING_LINE = /^[A-Za-z0-9_+.-]*[ \t]*$/;

/**
 * A reply that is wholly one fenced block, taken out of its fence; any other text as it is. The rule, by hand and linear in the
 * text (no pattern runs over white space): after the text is trimmed at its ends it opens with three backticks, a language word that
 * may be empty and blanks, and the end of that line; it closes with three backticks, which may follow blanks and one line end; and
 * the inside holds no three backticks (a second block does). This takes the fence off and nothing else: it does not look inside
 * (that is `readReply`, which where the text does not parse reads exactly one valid object among words, `objectAmongWords`) and
 * does not repair what is inside.
 */
export function unwrapFence(text: string): { text: string; unwrapped: boolean } {
  const same = { text, unwrapped: false };
  const t = text.trim();
  if (t.length < 2 * FENCE.length + 1 || !t.startsWith(FENCE) || !t.endsWith(FENCE)) return same;
  const eol = t.indexOf('\n');
  if (eol < 0 || eol + 1 > t.length - FENCE.length) return same;
  const opening = t.slice(FENCE.length, eol).replace(/\r$/, '');
  if (!OPENING_LINE.test(opening)) return same;
  let inside = t.slice(eol + 1, t.length - FENCE.length);
  // The closing fence may follow blanks, and before them one line end.
  let end = inside.length;
  while (end > 0 && (inside[end - 1] === ' ' || inside[end - 1] === '\t')) end--;
  if (end > 0 && inside[end - 1] === '\n') end--;
  if (end > 0 && inside[end - 1] === '\r') end--;
  inside = inside.slice(0, end);
  return inside.includes(FENCE) ? same : { text: inside, unwrapped: true };
}

/** The most places a `{` is tried from when an object is looked for among words; a reply with more is not read. */
const MAX_OBJECT_STARTS = 50;

/** Whether a `{` at `at` opens what looks like a JSON object: white space may follow it, then a quotation mark (a key). */
const looksLikeJson = (text: string, at: number) => /^\{\s*"/.test(text.slice(at, at + 64));

/**
 * The one JSON object among words, or undefined. Used only where the whole text does not parse, and never on a reply that was cut
 * off. The text is scanned for spans that open with `{` and close at the matching `}` (braces inside a string do not count). A span
 * that parses as an object is a candidate, and the scan goes on after it. A span that closes but does not parse is skipped whole, so
 * nothing inside a broken object is picked out. The model must plainly have meant the one object, so these are refused (undefined):
 * a `{` that looks like a JSON object (`{`, white space, a quotation mark) and never closes, wherever it stands, since a candidate
 * after it lies inside it and one before it was followed by an attempt that did not finish; and a broken span that looks like a JSON
 * object and FOLLOWS the candidate, since a later attempt that failed means the earlier one was not the answer. A broken JSON-looking
 * span BEFORE the one candidate is a restart and is read past. Braces round words ("{see below}", a lone "{") count for nothing,
 * either side. Exactly one candidate is an answer; none, or two or more, is undefined. A list or a bare value is never one.
 * Nothing is repaired.
 */
export function objectAmongWords(text: string): Record<string, unknown> | undefined {
  const found: Record<string, unknown>[] = [];
  let starts = 0;
  let from = text.indexOf('{');
  while (from >= 0) {
    if (++starts > MAX_OBJECT_STARTS) return undefined;
    let depth = 0;
    let inString = false;
    let end = -1;
    for (let i = from; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        end = i;
        break;
      }
    }
    if (end < 0) {
      // An object that never closes: a candidate inside it is not the model's meaning, and one before it was followed by an unfinished try.
      if (looksLikeJson(text, from)) return undefined;
      from = text.indexOf('{', from + 1);
      continue;
    }
    try {
      // A span that opens with `{` and parses is an object, never a list or a bare value.
      found.push(JSON.parse(text.slice(from, end + 1)) as Record<string, unknown>);
    } catch {
      // Braces round words, or a broken object: skipped whole. A broken object that follows the candidate refuses it.
      if (found.length > 0 && looksLikeJson(text, from)) return undefined;
    }
    if (found.length > 1) return undefined;
    from = text.indexOf('{', end + 1);
  }
  return found.length === 1 ? found[0] : undefined;
}

/**
 * What `readReply` makes of a reply: its value, or that it did not parse, or that it parsed and the schema refused it. In the last
 * case, where every issue was a text over its limit (`failedOnLengthAlone`), `refusedForLength` is the parsed reply itself, as the
 * model wrote it: for the caller that asks again, in memory, never logged, stored or put in a message.
 */
export type ReadReply<T> =
  | { ok: true; value: T; unwrapped?: true; among?: true }
  | { ok: false; parsed: false }
  | { ok: false; parsed: true; issues: ReplyIssue[]; refusedForLength?: unknown };

/**
 * Whether a schema's refusal was for length alone: there is at least one issue, and every one is a STRING over its maximum (the
 * schema's `too_big` on a string). A list with too many items, a number over its maximum, a missing key, a wrong kind, an unrecognised
 * key and a rule of the schema's own are each another kind, and one of them makes the refusal not length alone. Takes the schema's own
 * issues (all of them, not only the few that ride on a result).
 */
export function failedOnLengthAlone(issues: readonly { code: string; origin?: unknown }[]): boolean {
  return issues.length > 0 && issues.every((i) => i.code === 'too_big' && i.origin === 'string');
}

/** What an unusable result carries of a refusal that parsed: its issues, and the parsed reply where the refusal was for length alone. */
export function refusalOf(read: { issues: ReplyIssue[]; refusedForLength?: unknown }): { issues: ReplyIssue[]; refusedForLength?: unknown } {
  return 'refusedForLength' in read ? { issues: read.issues, refusedForLength: read.refusedForLength } : { issues: read.issues };
}

/**
 * The length of the text a schema checked, from the input its refusal reports (`reportInput`): after an `overwrite` that is the
 * overwritten text, so a schema that tidies white space gives the tidied length and one that does not gives the text's own.
 * Undefined where the issue reports no text.
 */
export function checkedLength(input: unknown): number | undefined {
  return typeof input === 'string' ? input.length : undefined;
}

/** Every key the schema names, at any depth: the only names a path may carry. Null where the schema cannot be described. */
function namesIn(schema: z.ZodType): Set<string> | null {
  try {
    const names = new Set<string>();
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (k === 'properties' && v !== null && typeof v === 'object') for (const name of Object.keys(v)) names.add(name);
        walk(v);
      }
    };
    walk(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }));
    return names;
  } catch {
    return null;
  }
}

/**
 * The one way a structured reply is read, by every provider: a reply wholly inside one fence is read as its inside is, then
 * the text is parsed as JSON and checked against the schema, exactly as a bare reply is. Where the text does not parse, exactly one JSON
 * object among words (`objectAmongWords`) is read as that object if it passes the schema, and the result is marked `among`, never
 * `unwrapped` (which marks only a reply that was wholly one fence and parsed as its inside), but only when the caller passes
 * `cut: false`, saying its provider learned that the reply was NOT cut off. With `cut: true`, or with no `cut` at all, nothing is read
 * from among words: the reply is read as it was before. A refusal by the schema lists its
 * issues (at most MAX_ISSUES): where, which kind, and for a text over its limit the limit and the length of the text the schema
 * checked (`checkedLength`). A path holds only list places and names the schema itself has: any other segment (a key the model
 * wrote, where a schema takes any key) is `*`. No text of the reply is in an issue.
 */
export function readReply<T>(text: string, schema: z.ZodType<T>, opts: { cut?: boolean } = {}): ReadReply<T> {
  const { text: inside, unwrapped } = unwrapFence(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(inside);
  } catch {
    // The whole text is not JSON. One object with words round it (or a stray end inside the one fence) is read as that object, if
    // it passes the schema; any other reply, and an object the schema refuses, is refused as it always was: not parsed, no issues.
    // Only where the caller says the reply was NOT cut off (`cut: false`): a cut reply is never rescued this way (a complete object
    // inside it may be a fragment or an example), and a caller that says nothing gets the strict reading of before.
    const among = opts.cut === false ? objectAmongWords(inside) : undefined;
    if (among === undefined) return { ok: false, parsed: false };
    const passed = schema.safeParse(among);
    if (!passed.success) return { ok: false, parsed: false };
    return { ok: true, value: passed.data, among: true };
  }
  const checked = schema.safeParse(parsed, { reportInput: true });
  if (checked.success) return unwrapped ? { ok: true, value: checked.data, unwrapped: true } : { ok: true, value: checked.data };
  const names = namesIn(schema);
  const issues = checked.error.issues.slice(0, MAX_ISSUES).map((i): ReplyIssue => {
    const path = i.path.map((k) => (typeof k === 'number' ? String(k) : typeof k === 'string' && names !== null && names.has(k) ? k : '*')).join('.');
    const issue: ReplyIssue = { path, code: i.code };
    const maximum = (i as { maximum?: unknown }).maximum;
    if (i.code === 'too_big' && typeof maximum === 'number') {
      issue.maximum = maximum;
      const length = checkedLength((i as { input?: unknown }).input);
      if (length !== undefined) issue.length = length;
    }
    return issue;
  });
  // Judged on every issue the schema found, not on the few that ride on the result.
  return failedOnLengthAlone(checked.error.issues) ? { ok: false, parsed: true, issues, refusedForLength: parsed } : { ok: false, parsed: true, issues };
}
