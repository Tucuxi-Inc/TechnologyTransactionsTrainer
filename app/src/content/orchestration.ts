import { z } from 'zod';
import { CONTEXT_POLES, FEATURES, INSTEAD } from './context-poles.ts';
import type { Context, Dimension, Feature, Instead, Tag } from './context-poles.ts';
import type { DetailFrom } from './depth.ts';

/**
 * The expert's orchestration file (`cards/orchestration.json`): what a habit calls in under which
 * conditions, and for each habit when it is done in full, lightly or not at all. This module holds the
 * schema and a check function. The app takes the trigger marks (`triggers`, through trigger-marks.ts) and the depth
 * statements (through orchestration-index.ts: an index without text, and each habit's words as its own chunk), at build
 * time; nothing of the patterns or pairs reaches it. The card tool imports these
 * names to validate its own output, so they are a contract.
 */

// The closed lists live in context-poles.ts (which imports nothing); every name is still exported from here.
export { CONTEXT_POLES, INSTEAD, FEATURES };
export type { Dimension, Tag, Context, Feature, Instead };

/** What a drafter may add (the card tool enforces it on a model's statements). */
export const ORCHESTRATION_LIMITS = { callsItIn: 6, branches: 8, selfQuestions: 8, depthList: 4, text: 240, insteadSays: 80 } as const;
/** The most characters (code points) of one paragraph of the lead's notes on a statement (`expert_note`). */
export const EXPERT_NOTE_MAX = 900;
/** The schema's own hard maxima for array lengths, so the expert's own statements are never refused for number. */
export const ORCHESTRATION_MAXIMA = { callsItIn: 12, branches: 24, selfQuestions: 20, depthList: 12 } as const;

const tagOf = <D extends Dimension>(dimension: D) =>
  z.strictObject({ dimension: z.literal(dimension), pole: z.enum(CONTEXT_POLES[dimension]) });
// Exported for a test alone: a run-time module builds its own tag schema from context-poles.ts (the static-graph test in trigger-marks.test.ts fails a run-time import of this module).
export const TagSchema = z.discriminatedUnion('dimension', [
  tagOf('stakes'),
  tagOf('complexity'),
  tagOf('reversibility'),
  tagOf('time'),
  tagOf('leverage'),
  tagOf('resources'),
  tagOf('relationship'),
  tagOf('watching'),
]);

const text = z.string().trim().min(1).max(ORCHESTRATION_LIMITS.text);
const insteadSays = z.string().trim().min(1).max(ORCHESTRATION_LIMITS.insteadSays);
const from = z.enum(['expert', 'model']);
// A model's statement the expert has confirmed on his review sheet; `from` stays 'model' (who drafted it). checkOrchestration refuses it beside `from: 'expert'`.
const confirmed = z.literal(true).optional();
// The lead's review page: a model's statement he reworded before confirming it (only beside `confirmed`), and, on a statement of his
// whose detail a model wrote, that he confirmed the detail, and whether he reworded it first. The rules that join them are checkOrchestration's.
const rewordedAtReview = z.literal(true).optional();
const detailConfirmed = z.literal(true).optional();
const detailRewordedAtReview = z.literal(true).optional();
// The features of the matter a pattern statement turns on (at most three); a feature named twice is a problem checkOrchestration names.
const features = z.array(z.enum(FEATURES)).max(3).optional();
// On a depth statement: the statement is the expert's, but which card's entry it sits on is a join a model made.
const placement = z.literal('model');
// The lead's confirmation that a statement of his, placed on a card by a model, belongs on that card: the literal true or absent (never false), only where `placement_from` is model (checkOrchestration).
const placementConfirmed = z.literal(true).optional();
// The mark that an accepting statement still keeps something to do: the literal true or absent (never false), and who made the reading.
const keepsAnAsk = z.literal(true).optional();
const keepsAnAskFrom = z.enum(['model', 'expert']).optional();
/**
 * The lead's own notes on a statement, of any list: a non-empty list of paragraphs in his order, each 1 to `EXPERT_NOTE_MAX`
 * characters with no line break, and who wrote them (`expert_note_from`, only 'expert'). Read here loosely (any strings) so that
 * checkOrchestration can name the statement for every bad form; the rules, and the rule that the two come as a pair, are its own.
 */
const expertNote = { expert_note: z.array(z.string()).optional(), expert_note_from: z.string().optional() };
// Whose choice one card id of a branch is (`id_grades`, keyed by card id): an id not listed is the expert's (the
// source names that card at that condition). 'pair': the expert's material pairs this pattern with that card
// elsewhere (in the file's `pairs`), and a model joined it to this condition. 'model': the drafter's own choice.
const idGrade_ = z.enum(['pair', 'model']);
const tags = z.array(TagSchema);

/**
 * What a trigger line (a habit card's `when_to_use` line, or a `calls_it_in` statement) is, as the content team's readers sorted
 * it: 'observable', a fact anyone in the room could see; 'diagnostic', a reading of facts. `mixed`: it holds both a fact and a
 * reading. A field is absent where the readers did not agree.
 */
export const TRIGGER_KINDS = ['observable', 'diagnostic'] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];
const triggerKind = z.enum(TRIGGER_KINDS);
const markFields = { kind: triggerKind.optional(), mixed: z.boolean().optional() };
/** The schema's message for a mark with neither field. scripts/check-bundle.mjs fails a dist/ that holds it. */
export const EMPTY_MARK_MESSAGE = 'a mark holds kind or mixed; an unmarked line is null';
// A mark holds at least one of the two: an unmarked line is null, never {}.
const markSchema = z.strictObject(markFields).refine((m) => m.kind !== undefined || m.mixed !== undefined, { message: EMPTY_MARK_MESSAGE });
export type TriggerMark = { kind?: TriggerKind; mixed?: boolean };
const cardId = z.string();
// An empty id is a problem checkOrchestration names with its place, not a bare schema failure.
const id = z.string();

const schema = z.strictObject({
  version: z.literal(1),
  pairs: z.array(z.strictObject({ orchestrator: cardId, orchestrated: cardId })),
  patterns: z.array(
    z.strictObject({
      card: cardId,
      calls_it_in: z.array(z.strictObject({ text, tags, from, confirmed, reworded_at_review: rewordedAtReview, features, ...markFields, ...expertNote })).max(ORCHESTRATION_MAXIMA.callsItIn),
      branches: z
        .array(z.strictObject({ id, when: text, tags, calls_in: z.array(cardId), leaves_out: z.array(cardId), why: text, from, confirmed, reworded_at_review: rewordedAtReview, features, id_grades: z.record(z.string(), idGrade_).optional(), ...expertNote }))
        .max(ORCHESTRATION_MAXIMA.branches),
      self_questions: z.array(z.strictObject({ text, tags: tags.optional(), from, confirmed, reworded_at_review: rewordedAtReview, features, ...expertNote })).max(ORCHESTRATION_MAXIMA.selfQuestions),
    }),
  ),
  depth: z.array(
    z.strictObject({
      card: cardId,
      in_full_when: z.array(z.strictObject({ id, text, tags, from, confirmed, reworded_at_review: rewordedAtReview, placement_from: placement.optional(), placement_confirmed: placementConfirmed, ...expertNote })).max(ORCHESTRATION_MAXIMA.depthList),
      lightly_when: z.array(z.strictObject({ id, text, tags, does: text, from, confirmed, reworded_at_review: rewordedAtReview, detail_from: from.optional(), detail_confirmed: detailConfirmed, detail_reworded_at_review: detailRewordedAtReview, placement_from: placement.optional(), placement_confirmed: placementConfirmed, ...expertNote })).max(ORCHESTRATION_MAXIMA.depthList),
      not_at_all_when: z
        .array(
          z.strictObject({
            id,
            text,
            tags,
            instead: z.enum(INSTEAD),
            instead_says: insteadSays,
            gives_up: text,
            note_for_later: text,
            from,
            confirmed,
            reworded_at_review: rewordedAtReview,
            detail_from: from.optional(),
            detail_confirmed: detailConfirmed,
            detail_reworded_at_review: detailRewordedAtReview,
            placement_from: placement.optional(),
            placement_confirmed: placementConfirmed,
            // A reading of the statement's own words, marked as such: it still keeps something to do. Only on `instead: 'accept'` and only as a pair (checkOrchestration); never `false`.
            keeps_an_ask: keepsAnAsk,
            keeps_an_ask_from: keepsAnAskFrom,
            ...expertNote,
          }),
        )
        .max(ORCHESTRATION_MAXIMA.depthList),
    }),
  ),
  provenance: z.strictObject({ reviewed: z.boolean() }),
  // One entry per marked habit card: a mark (or null) for each of its when_to_use lines, in order.
  triggers: z.array(z.strictObject({ card: cardId, when_to_use: z.array(z.union([z.null(), markSchema])) })).optional(),
});

/** Whose call a statement is: the expert's own, a model's that the expert confirmed, or a model's not yet reviewed. */
export type CallFrom = 'expert' | 'confirmed' | 'model';
export const callFrom = (s: { from: 'expert' | 'model'; confirmed?: true }): CallFrom => (s.from === 'expert' ? 'expert' : s.confirmed === true ? 'confirmed' : 'model');

export type Orchestration = z.infer<typeof schema>;
/** Strict at every level: an unknown key is a problem. */
export const OrchestrationSchema: z.ZodType<Orchestration> = schema;

/** Whose words a statement's detail fields are (`does`; `gives_up` and `note_for_later`): `detail_from` when present, else `from`. */
export const detailFrom = (statement: { from: 'expert' | 'model'; detail_from?: 'expert' | 'model' }): 'expert' | 'model' => statement.detail_from ?? statement.from;
/**
 * Whose words a statement's detail is as the learner is told: 'confirmed' when its call is a model's the expert confirmed (his confirmation
 * covers the whole statement) or when it is his own statement whose model-written detail he confirmed; otherwise `detailFrom`.
 */
export const detailOf = (statement: { from: 'expert' | 'model'; confirmed?: true; detail_from?: 'expert' | 'model'; detail_confirmed?: true }): DetailFrom =>
  callFrom(statement) === 'confirmed' || (statement.from === 'expert' && statement.detail_from === 'model' && statement.detail_confirmed === true) ? 'confirmed' : detailFrom(statement);
/** Whose choice the placement of a depth statement is: 'model' when `placement_from` is present (the words are the expert's, the card entry it sits on was joined by a model), else 'expert'. */
export const placementFrom = (statement: { from?: 'expert' | 'model'; placement_from?: 'model' }): 'expert' | 'model' => (statement.placement_from === undefined ? 'expert' : 'model');
/**
 * Whose choice one card id of a branch is: 'model' for any id of a branch whose `from` is 'model'; otherwise the listed grade, else 'expert'.
 * It answers 'expert' for an id the branch does not name, so a caller passes only ids taken from that branch's `calls_in` and `leaves_out`.
 */
export const idGrade = (branch: { from: 'expert' | 'model'; id_grades?: Record<string, 'pair' | 'model'> }, id: string): 'expert' | 'pair' | 'model' =>
  branch.from === 'model' ? 'model' : branch.id_grades !== undefined && Object.hasOwn(branch.id_grades, id) ? branch.id_grades[id] : 'expert';

/**
 * The mark on one of a card's when_to_use lines (by its index in the card), or null: an unmarked line, a card the file does
 * not list, or a line it does not reach.
 */
export function triggerMark(file: Pick<Orchestration, 'triggers'>, cardId: string, lineIndex: number): TriggerMark | null {
  const entry = (file.triggers ?? []).find((t) => t.card === cardId);
  if (!entry || !Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= entry.when_to_use.length) return null;
  return entry.when_to_use[lineIndex];
}

/**
 * What the check needs of the cards. A loaded Content and a Catalog both satisfy it. `when_to_use`: a card's trigger lines,
 * when the source has them (a loaded Content does; a Catalog does not); the length of a `triggers` list is checked only then.
 */
export interface OrchestrationCards {
  teachable(): { id: string; when_to_use?: readonly string[] }[];
  topics(): { id: string }[];
}

const MAX_SCHEMA_LINES = 50;
const BANNED = /\b(wrong|incorrect)\b/i;
/** A line break of any kind: a note of the lead's is one paragraph. */
const LINE_BREAK = /[\n\r\v\f\u0085\p{Zl}\p{Zp}]/u;

/** Problems with a parsed-or-not orchestration file against the cards it names; empty when it may be used. */
export function checkOrchestration(raw: unknown, cards: OrchestrationCards): string[] {
  try {
    const parsed = OrchestrationSchema.safeParse(raw);
    if (!parsed.success) {
      const lines = parsed.error.issues.map((i) => `orchestration: ${i.path.map(String).join('.') || '(root)'}: ${i.message}`);
      return lines.length <= MAX_SCHEMA_LINES ? lines : [...lines.slice(0, MAX_SCHEMA_LINES), `and ${lines.length - MAX_SCHEMA_LINES} more`];
    }
    return problemsOf(parsed.data, cards);
  } catch (e) {
    return [`orchestration: could not be checked: ${e instanceof Error ? e.message : String(e)}`];
  }
}

function problemsOf(file: Orchestration, cards: OrchestrationCards): string[] {
  const problems: string[] = [];
  const teachableCards = cards.teachable();
  const teachable = new Set(teachableCards.map((c) => c.id));
  const lines = new Map(teachableCards.map((c) => [c.id, c.when_to_use]));
  const topics = new Set(cards.topics().map((c) => c.id));
  const isHabit = (x: string) => teachable.has(x);

  // 2, 3: pairs
  const seenPairs = new Set<string>();
  file.pairs.forEach((p, i) => {
    const where = `pairs[${i}]`;
    if (!isHabit(p.orchestrator)) problems.push(`${where}: orchestrator "${p.orchestrator}" is not a card`);
    if (!isHabit(p.orchestrated) && !topics.has(p.orchestrated)) problems.push(`${where}: orchestrated "${p.orchestrated}" is not a card`);
    if (p.orchestrator === p.orchestrated) problems.push(`${where}: "${p.orchestrator}" is named on both sides`);
    const key = JSON.stringify([p.orchestrator, p.orchestrated]);
    if (seenPairs.has(key)) problems.push(`${where}: the pair "${p.orchestrator}" and "${p.orchestrated}" appears twice`);
    seenPairs.add(key);
  });

  // 2, 4: pattern and depth cards
  const dup = (part: string, list: { card: string }[]) => {
    const seen = new Set<string>();
    list.forEach((e, i) => {
      if (!isHabit(e.card)) problems.push(`${part}[${i}]: card "${e.card}" is not a card`);
      if (seen.has(e.card)) problems.push(`${part}[${i}]: a second entry for card "${e.card}"`);
      seen.add(e.card);
    });
  };
  dup('patterns', file.patterns);
  dup('depth', file.depth);

  const ids = new Map<string, string>();
  const checkId = (where: string, value: string) => {
    const key = value.trim();
    if (key === '') return void problems.push(`${where}: empty id`);
    const first = ids.get(key);
    if (first === undefined) ids.set(key, where);
    else problems.push(`${where}: id "${key}" is already used, first at ${first}`);
  };
  const checkTags = (where: string, list: Tag[] | undefined) => {
    const seen = new Set<string>();
    for (const t of list ?? []) {
      if (seen.has(t.dimension)) problems.push(`${where}: two tags of the dimension "${t.dimension}", which cannot both hold`);
      seen.add(t.dimension);
    }
  };
  const checkConfirmed = (where: string, s: { from: 'expert' | 'model'; confirmed?: true; reworded_at_review?: true }) => {
    if (s.confirmed !== undefined && s.from === 'expert') problems.push(`${where}: confirmed is allowed only on a statement from the model`);
    if (s.reworded_at_review !== undefined && s.confirmed === undefined) problems.push(`${where}: reworded_at_review is allowed only beside confirmed`);
  };
  // A model's detail on a statement of his, which he confirmed (and perhaps reworded first). Where both of the first two rules fail only the first is said.
  const checkDetailMarks = (where: string, s: { from: 'expert' | 'model'; detail_from?: 'expert' | 'model'; detail_confirmed?: true; detail_reworded_at_review?: true }) => {
    if (s.detail_confirmed !== undefined) {
      if (s.from !== 'expert') problems.push(`${where}: detail_confirmed is allowed only on a statement from the expert`);
      else if (s.detail_from !== 'model') problems.push(`${where}: detail_confirmed is allowed only where detail_from is model`);
    }
    if (s.detail_reworded_at_review !== undefined && s.detail_confirmed === undefined) problems.push(`${where}: detail_reworded_at_review is allowed only beside detail_confirmed`);
  };
  const checkFeatures = (where: string, list: readonly Feature[] | undefined) => {
    const seen = new Set<string>();
    for (const f of list ?? []) {
      if (seen.has(f)) problems.push(`${where}: the feature "${f}" is named twice`);
      seen.add(f);
    }
  };
  // The lead's own notes on a statement: the pair or neither; his alone; at least one paragraph; each one paragraph, not blank, within the limit.
  const checkNote = (where: string, s: { expert_note?: string[]; expert_note_from?: string }) => {
    const { expert_note: notes, expert_note_from: by } = s;
    if (notes === undefined && by === undefined) return;
    if (notes === undefined || by === undefined) return void problems.push(`${where}: expert_note needs expert_note_from, and the other way round`);
    if (by !== 'expert') problems.push(`${where}: expert_note_from is "${by}"; the only value allowed is "expert"`);
    if (notes.length === 0) problems.push(`${where}: expert_note is empty; it holds at least one note`);
    notes.forEach((note, n) => {
      const length = [...note].length;
      if (note.trim() === '') problems.push(`${where}: expert_note[${n}] is empty`);
      else if (length > EXPERT_NOTE_MAX) problems.push(`${where}: expert_note[${n}] is ${length} characters; the most is ${EXPERT_NOTE_MAX}`);
      if (LINE_BREAK.test(note)) problems.push(`${where}: expert_note[${n}] holds a line break; each note is one paragraph`);
    });
  };
  const checkWords = (where: string, fields: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(fields)) {
      if (value !== undefined && BANNED.test(value)) problems.push(`${where}: ${name} holds the word "${value.match(BANNED)![1].toLowerCase()}", which learners are shown or asked`);
    }
  };

  for (const p of file.patterns) {
    const at = (part: string, i: number) => `patterns[${p.card}] ${part}[${i}]`;
    p.calls_it_in.forEach((s, i) => {
      checkTags(at('calls_it_in', i), s.tags);
      checkConfirmed(at('calls_it_in', i), s);
      checkFeatures(at('calls_it_in', i), s.features);
      checkWords(at('calls_it_in', i), { text: s.text });
      checkNote(at('calls_it_in', i), s);
    });
    p.branches.forEach((b, i) => {
      const where = `patterns[${p.card}] branch "${b.id}"`;
      const place = b.id.trim() === '' ? at('branches', i) : where;
      checkId(at('branches', i), b.id);
      checkTags(place, b.tags);
      checkConfirmed(place, b);
      checkFeatures(place, b.features);
      checkWords(place, { when: b.when, why: b.why });
      checkNote(place, b);
      for (const x of b.calls_in) if (!isHabit(x)) problems.push(`${place}: calls_in "${x}" is not a card`);
      for (const x of b.leaves_out) if (!isHabit(x)) problems.push(`${place}: leaves_out "${x}" is not a card`);
      const shared = b.calls_in.filter((x) => b.leaves_out.includes(x));
      if (shared.length > 0) problems.push(`${place}: "${[...new Set(shared)].join('", "')}" is both called in and left out`);
      if ([...b.calls_in, ...b.leaves_out].includes(p.card)) problems.push(`${place}: names its own pattern's card "${p.card}"`);
      if (b.id_grades !== undefined) {
        const entries = Object.entries(b.id_grades);
        if (b.from === 'model') problems.push(`${place}: id_grades is not allowed on a branch from the model`);
        if (entries.length === 0) problems.push(`${place}: id_grades is empty`);
        for (const [x, grade] of entries) {
          if (!b.calls_in.includes(x) && !b.leaves_out.includes(x)) problems.push(`${place}: id_grades grades "${x}", which is not in calls_in or leaves_out`);
          else if (grade === 'pair' && !file.pairs.some((q) => (q.orchestrator === p.card && q.orchestrated === x) || (q.orchestrated === p.card && q.orchestrator === x)))
            problems.push(`${place}: "${x}" is graded "pair" but is not paired with "${p.card}" in pairs`);
        }
      }
    });
    p.self_questions.forEach((q, i) => {
      const where = at('self_questions', i);
      checkTags(where, q.tags);
      checkConfirmed(where, q);
      checkFeatures(where, q.features);
      checkWords(where, { text: q.text });
      checkNote(where, q);
      const t = q.text.trim();
      if ((t.match(/\?/g) ?? []).length !== 1 || !t.endsWith('?')) problems.push(`${where}: must hold exactly one question mark, at its end`);
    });
  }

  // The trigger marks: one entry per teaching habit card, as many marks as the card has lines.
  const marked = new Set<string>();
  (file.triggers ?? []).forEach((t, i) => {
    const where = `triggers[${i}]`;
    if (!isHabit(t.card)) problems.push(`${where}: card "${t.card}" is not a teaching habit card that may be taught`);
    else if (marked.has(t.card)) problems.push(`${where}: a second entry for card "${t.card}"`);
    else {
      const own = lines.get(t.card);
      if (own !== undefined && own.length !== t.when_to_use.length) problems.push(`${where}: card "${t.card}" has ${own.length} when_to_use lines; the list has ${t.when_to_use.length}`);
    }
    marked.add(t.card);
  });

  for (const d of file.depth) {
    const parts = [
      ['in_full_when', d.in_full_when],
      ['lightly_when', d.lightly_when],
      ['not_at_all_when', d.not_at_all_when],
    ] as const;
    if (parts.every(([, list]) => list.length === 0)) problems.push(`depth[${d.card}]: all three lists are empty`);
    for (const [part, list] of parts) {
      (list as { id: string; text: string; tags: Tag[]; from: 'expert' | 'model'; confirmed?: true; reworded_at_review?: true; detail_from?: 'expert' | 'model'; detail_confirmed?: true; detail_reworded_at_review?: true; placement_from?: 'model'; placement_confirmed?: true; does?: string; gives_up?: string; note_for_later?: string; instead_says?: string; instead?: Instead; keeps_an_ask?: true; keeps_an_ask_from?: 'model' | 'expert'; expert_note?: string[]; expert_note_from?: string }[]).forEach((s, i) => {
        const where = s.id.trim() === '' ? `depth[${d.card}] ${part}[${i}]` : `depth[${d.card}] ${part} "${s.id}"`;
        checkId(`depth[${d.card}] ${part}[${i}]`, s.id);
        checkTags(where, s.tags);
        checkConfirmed(where, s);
        checkDetailMarks(where, s);
        if (s.placement_from !== undefined && s.from === 'model') problems.push(`${where}: placement_from is allowed only on a statement from the expert`);
        if (s.placement_confirmed !== undefined && s.placement_from !== 'model') problems.push(`${where}: placement_confirmed is allowed only where placement_from is model`);
        // The mark that it keeps something: the schema's strict objects refuse either field on the other two lists and `false` anywhere.
        const marks = [s.keeps_an_ask, s.keeps_an_ask_from].filter((m) => m !== undefined).length;
        if (marks > 0 && (part !== 'not_at_all_when' || s.instead !== 'accept')) problems.push(`${where}: keeps_an_ask and keeps_an_ask_from are allowed only on a statement whose instead is accept`);
        else if (marks === 1) problems.push(`${where}: keeps_an_ask needs keeps_an_ask_from, and the other way round`);
        checkWords(where, { text: s.text, does: s.does, gives_up: s.gives_up, note_for_later: s.note_for_later, instead_says: s.instead_says });
        checkNote(where, s);
      });
    }
  }
  return problems;
}
