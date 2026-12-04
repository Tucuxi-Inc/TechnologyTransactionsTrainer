// Every prompt is built from fixed slots with hard caps, so its size never
// grows with the length of the session. Caps are in tokens; characters are
// estimated at CHARS_PER_TOKEN.
export const CHARS_PER_TOKEN = 3;

export const SLOTS = { role: 800, card: 1200, scenario: 1500, point: 500, conversation: 800, answer: 600 } as const;

// The UI caps the learner's answer here; it fits the answer slot with room to spare.
export const MAX_ANSWER_CHARS = 1500;

// The Frame's own-question box stops here (ui/session/FrameStage.tsx), so the fact-matching prompt
// never carries a longer question.
export const MAX_QUESTION_CHARS = 300;

export class BudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetError';
  }
}

export type Slot = keyof typeof SLOTS;

const cap = (slot: Slot): number => SLOTS[slot] * CHARS_PER_TOKEN;

/** A slot's room in characters, with the room of each slot lent to it, each counted once and never the slot itself. */
export function roomOf(slot: Slot, lent: readonly Slot[] = []): number {
  return [slot, ...new Set(lent.filter((s) => s !== slot))].reduce((n, s) => n + cap(s), 0);
}

/**
 * A loan of room: slot `to` may also use the room of the slots `from`, which the caller leaves empty. The prompt's
 * whole room does not grow; the text is printed once, under `to`'s own heading.
 */
export interface Lend { to: Slot; from: readonly Slot[] }

// The newest lines that fit within the slot, in their original order.
// generate.ts reaskText charges the conversation slot the same way (the whole text's length): change both together.
export function newestLines(text: string, max: number): string {
  const lines = text.split('\n');
  const kept: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const cost = lines[i].length + (kept.length > 0 ? 1 : 0);
    if (used + cost > max) break;
    kept.unshift(lines[i]);
    used += cost;
  }
  return kept.join('\n');
}

const HEADINGS: Record<'scenario' | 'point' | 'conversation' | 'answer', string> = {
  scenario: 'SCENARIO',
  point: 'POINT',
  conversation: 'RECENT CONVERSATION',
  answer: 'LEARNER',
};

// role and card go to the system text; the rest go to the user text. A part
// over its cap throws, except `conversation`, which keeps the newest lines that fit. With `lend`, one slot's cap is
// its room with the room of the slots lent to it (roomOf); a lent slot that holds text, or one lent to itself, throws.
// Several loans may be given, each to a different slot; a slot lent twice, or lent while it borrows, throws.
// With `headings`, a slot of the user text is printed under the heading given for it instead of its usual one (the shortening prompt
// prints its texts, in the scenario slot, under its own heading); every cap and every rule above is the same.
export function assemble(
  parts: Partial<Record<Slot, string>>,
  opts: { lend?: Lend | readonly Lend[]; headings?: Partial<Record<keyof typeof HEADINGS, string>> } = {},
): { system: string; user: string } {
  const lends: readonly Lend[] = opts.lend === undefined ? [] : Array.isArray(opts.lend) ? opts.lend : [opts.lend as Lend];
  const lent = new Set<Slot>();
  for (const lend of lends) {
    if (lends.filter((l) => l.to === lend.to).length > 1) throw new BudgetError(`The ${lend.to} slot borrows twice.`);
    for (const s of lend.from) {
      if (s === lend.to) throw new BudgetError(`The ${s} slot cannot be lent to itself.`);
      if (lent.has(s) || lends.some((l) => l.to === s)) throw new BudgetError(`The ${s} slot is lent twice, or lent while it borrows.`);
      lent.add(s);
      if (parts[s] !== undefined && parts[s] !== '') throw new BudgetError(`The ${s} slot is lent to ${lend.to}, but it holds text.`);
    }
  }
  const roomFor = (slot: Slot) => {
    const lend = lends.find((l) => l.to === slot);
    return lend ? roomOf(slot, lend.from) : cap(slot);
  };
  const text = {} as Record<Slot, string>;
  for (const slot of Object.keys(SLOTS) as Slot[]) {
    let value = parts[slot];
    if (value === undefined || value === '') continue;
    if (slot === 'conversation') value = newestLines(value, roomFor(slot));
    else if (value.length > roomFor(slot)) {
      throw new BudgetError(`The ${slot} part is ${value.length} characters; its cap is ${roomFor(slot)}.`);
    }
    if (value !== '') text[slot] = value;
  }
  const system = [text.role, text.card].filter(Boolean).join('\n\n');
  const user = (['scenario', 'point', 'conversation', 'answer'] as const)
    .filter((slot) => text[slot])
    .map((slot) => `${opts.headings?.[slot] ?? HEADINGS[slot]}\n${text[slot]}`)
    .join('\n\n');
  return { system, user };
}

// A note from the model (the draft note, the changed-fact note) is accepted up to
// MODEL_NOTE_ACCEPT_CHARS and shown at most MODEL_NOTE_SHOWN_CHARS; anything longer is rejected.
export const MODEL_NOTE_SHOWN_CHARS = 600;
export const MODEL_NOTE_ACCEPT_CHARS = 2000;
// The fallback acknowledgement quotes the learner's span only up to this many characters.
export const MODEL_QUOTE_SHOWN_CHARS = 300;

// Not the narrative's sentence rule (engine/readback.ts): trimming needs only a safe place to cut,
// at the end of the text too, and cutting after an abbreviation such as "U.S." costs no more than
// a shorter note; the narrative's rule decides which sentences are kept, so it must not split one.
const SENTENCE_END = /[.!?]["'”’)\]]*(?=\s|$)/g;

/**
 * Shortens model output to at most `limit` characters: at the last sentence end within the
 * limit, or, when there is none, at the last word boundary with an ellipsis. Only for model
 * output; the learner's own text is never trimmed.
 */
export function trimModelText(text: string, limit: number): string {
  const t = text.trim();
  if (t.length <= limit) return t;
  let end = -1;
  for (const m of t.matchAll(SENTENCE_END)) {
    const after = m.index + m[0].length;
    if (after > limit) break;
    end = after;
  }
  if (end > 0) return t.slice(0, end);
  // The kept words and "…" together stay within the limit: cut at a space at or before limit - 1.
  let space = limit - 1;
  while (space > 0 && !/\s/.test(t[space])) space--;
  const words = (space > 0 ? t.slice(0, space) : t.slice(0, limit - 1)).trimEnd();
  return `${words}…`;
}
