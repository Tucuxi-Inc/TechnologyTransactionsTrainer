import { z } from 'zod';
import { ORCHESTRATION } from '../config/thresholds.ts';
import { CONTEXT_POLES, INSTEAD } from './context-poles.ts';
import type { Context, Dimension } from './context-poles.ts';
import { MOVES } from './depth.ts';

export const LevelSchema = z.enum(['guided', 'supported', 'independent']);
export type Level = z.infer<typeof LevelSchema>;

/** The most points a scenario at each level may hold. */
export const POINT_CAPS: Record<Level, number> = { guided: 3, supported: 4, independent: 6 };

export const QuestionWordSchema = z.enum(['who', 'what', 'when', 'where', 'why', 'how']);
export type QuestionWord = z.infer<typeof QuestionWordSchema>;

export const MattersSchema = z.enum(['most', 'yes', 'no']);
export type Matters = z.infer<typeof MattersSchema>;

export const ProvenanceSchema = z.object({
  origin: z.enum(['expert_work', 'research', 'model_drafted']),
  reviewed: z.boolean(),
  reviewer: z.string().optional(),
  reviewed_on: z.string().optional(),
  source_skill: z.string(),
  /** True: a model added to what the origin gave. Absent: no additions. */
  model_additions: z.boolean().optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const CriterionSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  nudge: z.string().min(1),
  smaller_steps: z.array(z.string().min(1)).min(1).max(2),
  reasoning: z.string().min(1),
});
export type Criterion = z.infer<typeof CriterionSchema>;

const PitfallSchema = z.object({ sign: z.string(), remedy: z.string() });

/** A cross-map link from an expert-layer card to a universal-layer one: what the general move adds, and whether the lead reviewed it. */
export const LinkSchema = z.object({ card: z.string().min(1), adds: z.string().min(1), reviewed: z.boolean() });
export type Link = z.infer<typeof LinkSchema>;

/**
 * True: a sample-only card. It is kept for the bundled scenarios that name it (the first-run sample among them)
 * and for nothing else: never taught, never a written scenario's topic, never listed or shown as a habit, and a
 * bundled scenario that names it is not offered as a seed. Absent means false.
 */
export const SampleOnlySchema = z.boolean().optional();

export const HabitCardSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('habit'),
    name: z.string().min(1),
    layer: z.enum(['expert', 'universal']),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    one_line: z.string().min(1),
    tags: z.array(z.string()),
    when_to_use: z.array(z.string()).min(1),
    when_not: z.array(z.string()).min(1),
    key_ideas: z.array(z.string()),
    misconceptions: z.array(z.string()),
    criteria: z.array(CriterionSchema).max(6),
    question_stems: z.partialRecord(z.enum(['who', 'what', 'when', 'where', 'why', 'how', 'whether']), z.array(z.string())),
    pitfalls: z.array(PitfallSchema),
    levels: z.object({ novice: z.string().min(1), competent: z.string().min(1), expert: z.string().min(1) }),
    examples: z.array(z.string()),
    links: z.object({
      comes_after: z.array(z.string()),
      works_with: z.array(z.string()),
      general_moves: z.array(LinkSchema),
    }),
    provenance: ProvenanceSchema,
    depth: z.enum(['map', 'teaching']),
    sample_only: SampleOnlySchema,
  })
  .superRefine((card, ctx) => {
    if (card.depth !== 'teaching') return;
    const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (card.key_ideas.length < 2) bad('key_ideas', 'a teaching-depth card needs at least two key ideas');
    if (card.misconceptions.length < 1) bad('misconceptions', 'a teaching-depth card needs at least one misconception');
    if (card.criteria.length < 1) bad('criteria', 'a teaching-depth card needs at least one criterion');
    const stems = Object.values(card.question_stems).reduce((n, list) => n + (list?.length ?? 0), 0);
    if (stems < 1) bad('question_stems', 'a teaching-depth card needs at least one question stem under some question word');
  });
export type HabitCard = z.infer<typeof HabitCardSchema>;

export const TopicCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('topic'),
  name: z.string().min(1),
  what_it_is: z.string().min(1),
  why_business_cares: z.string().min(1),
  usual_positions: z.array(z.string()).min(2),
  what_to_ask: z.array(z.string()).min(2),
  pitfalls: z.array(PitfallSchema).min(1),
  check_questions: z.array(z.string()).min(1),
  glossary: z.array(z.object({ term: z.string(), meaning: z.string() })).min(1),
  links: z.object({ works_with: z.array(z.string()) }),
  provenance: ProvenanceSchema,
  sample_only: SampleOnlySchema,
});
export type TopicCard = z.infer<typeof TopicCardSchema>;

export const CardSchema = z.union([HabitCardSchema, TopicCardSchema]);
export type Card = HabitCard | TopicCard;

export const FactSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  word: QuestionWordSchema,
  matters: MattersSchema,
  why: z.string(),
  who_knows: z.string(),
});
export type Fact = z.infer<typeof FactSchema>;

export const SuggestionSchema = z.object({
  id: z.string().min(1),
  word: QuestionWordSchema,
  text: z.string().min(1),
  fact: z.string().min(1),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;

/**
 * One more question on a point the learner has already been credited for. `notice` is the index
 * (never 0, the key notice) of the one idea pressed on. `question` is asked, once, when a credited
 * answer did not show that notice; `tell` is said if the reply still does not. Both are scripted,
 * so the mentor's press is never model-written. The pressed notice should hold one idea: a reader
 * marks a two-idea notice shown, or not shown, for the wrong half. The lengths are capped so the
 * prompts that carry them always fit, and over-long content fails to load instead of failing at
 * the learner's turn.
 */
export const PRESS_QUESTION_MAX = 300;
export const PRESS_TELL_MAX = 600;
export const PressSchema = z.object({
  notice: z.number().int().min(1),
  question: z.string().min(1).max(PRESS_QUESTION_MAX),
  tell: z.string().min(1).max(PRESS_TELL_MAX),
});
export type Press = z.infer<typeof PressSchema>;

export const RungSchema = z.enum(['novice', 'competent', 'expert']);
export type Rung = z.infer<typeof RungSchema>;

export const NoticeSchema = z.object({
  /** What the learner did, past tense, no full stop. Shown once found or once the point closes. */
  label: z.string().trim().min(1).max(80),
  /** What the model reads an answer against. Never shown while the point is open. */
  text: z.string().min(1),
  /**
   * The facts of the scenario this notice (its label and text) relies on, by id, in the scenario's order: the device's reading of the
   * written text, as a point's `relies` is read (generate-checks.ts `withRelied`). A notice whose facts the learner does not yet have is
   * not counted against them (paid run 3, finding 1; engine/session.ts `uncountedNotices`). Absent on a reviewed or an own scenario and
   * on one written before it existed: the notice counts as it always did.
   */
  relies: z.array(z.string().trim().min(1)).optional(),
});
export type Notice = z.infer<typeof NoticeSchema>;

const DIMENSIONS = Object.keys(CONTEXT_POLES) as Dimension[];
const tagOf = <D extends Dimension>(dimension: D) => z.strictObject({ dimension: z.literal(dimension), pole: z.enum(CONTEXT_POLES[dimension]) });
/** One fact of a situation a statement turns on. Built here from the closed lists, so this run-time module never imports the orchestration schema. */
export const TagSchema = z.discriminatedUnion('dimension', [
  tagOf('stakes'), tagOf('complexity'), tagOf('reversibility'), tagOf('time'),
  tagOf('leverage'), tagOf('resources'), tagOf('relationship'), tagOf('watching'),
]);

/** A situation's facts: a pole for every dimension, and nothing else. */
export const ContextSchema: z.ZodType<Context> = z.strictObject({
  stakes: z.enum(CONTEXT_POLES.stakes),
  complexity: z.enum(CONTEXT_POLES.complexity),
  reversibility: z.enum(CONTEXT_POLES.reversibility),
  time: z.enum(CONTEXT_POLES.time),
  leverage: z.enum(CONTEXT_POLES.leverage),
  resources: z.enum(CONTEXT_POLES.resources),
  relationship: z.enum(CONTEXT_POLES.relationship),
  watching: z.enum(CONTEXT_POLES.watching),
});

/** The most characters of a statement's words, and of what is said in place of the habit. */
const DEPTH_TEXT_MAX = 240;
const DEPTH_SAYS_MAX = 80;
const depthBase = {
  /** The app's id for the statement the picker chose. */
  statement: z.string().trim().min(1),
  when: z.string().trim().min(1).max(DEPTH_TEXT_MAX),
  call: z.enum(['expert', 'confirmed', 'model']),
  /** Whose words the detail is. 'confirmed': a model's the expert confirmed, whether its call or a detail on his own call. */
  detail: z.enum(['expert', 'confirmed', 'model']),
  /** The call's statement was reworded at review before it was confirmed. */
  reworded: z.literal(true).optional(),
  /** The expert reworded a model's detail on his own statement before confirming it. */
  detailReworded: z.literal(true).optional(),
  placed: z.boolean(),
  /** The expert confirmed that the model's placement belongs on this habit; only on a placed statement. */
  placedConfirmed: z.literal(true).optional(),
  tags: z.array(TagSchema),
  /** The fact of the scenario the statement turns on, set when the scenario is written. */
  fact: z.string().trim().min(1).optional(),
};
const text = (max: number) => z.string().trim().min(1).max(max);
/** The four fields of what is done in place of the habit, carried by every kind of point but 'lightly'. */
const insteadFields = {
  instead: z.enum(INSTEAD),
  insteadSays: text(DEPTH_SAYS_MAX),
  givesUp: text(DEPTH_TEXT_MAX),
  noteForLater: text(DEPTH_TEXT_MAX),
};
/**
 * A point where an experienced counsel does less than the whole habit, from a statement the picker chose by id: lightly
 * (asks for little), or by what is done instead (conceded, gone ahead without, deferred, held, or taken to whoever owns the
 * risk), whose move belongs to its kind. The field names are the prose's own.
 */
export const PointDepthSchema = z
  .discriminatedUnion('level', [
    z.strictObject({ ...depthBase, level: z.literal('lightly'), does: text(DEPTH_TEXT_MAX) }),
    // `keepsAnAsk`: the file marks that this accepting statement still keeps something to do (see `keepsSomething`); absent on a point stored before it existed.
    z.strictObject({ ...depthBase, ...insteadFields, level: z.literal('concede'), keepsAnAsk: z.literal(true).optional() }),
    z.strictObject({ ...depthBase, ...insteadFields, level: z.literal('go_ahead') }),
    z.strictObject({ ...depthBase, ...insteadFields, level: z.literal('defer') }),
    z.strictObject({ ...depthBase, ...insteadFields, level: z.literal('hold') }),
    z.strictObject({ ...depthBase, ...insteadFields, level: z.literal('escalate') }),
  ])
  .superRefine((d, ctx) => {
    const dims = d.tags.map((t) => t.dimension);
    if (new Set(dims).size !== dims.length) ctx.addIssue({ code: 'custom', path: ['tags'], message: 'a statement names each dimension at most once, so none can be tagged twice' });
    if (d.call === 'model' && d.detail === 'confirmed') ctx.addIssue({ code: 'custom', path: ['detail'], message: "a model's call never has a confirmed detail" });
    if (d.call === 'confirmed' && d.detail !== 'confirmed') ctx.addIssue({ code: 'custom', path: ['detail'], message: 'a confirmed call has a confirmed detail' });
    if (d.reworded === true && d.call !== 'confirmed') ctx.addIssue({ code: 'custom', path: ['reworded'], message: 'reworded is allowed only with a confirmed call' });
    if (d.detailReworded === true && d.detail !== 'confirmed') ctx.addIssue({ code: 'custom', path: ['detailReworded'], message: 'detailReworded is allowed only with a confirmed detail' });
    if (d.level === 'lightly') return;
    if (d.level === 'concede' && d.keepsAnAsk === true && d.instead !== 'accept') ctx.addIssue({ code: 'custom', path: ['keepsAnAsk'], message: 'keepsAnAsk is allowed only where the move is "accept"' });
    if (d.call === 'model') ctx.addIssue({ code: 'custom', path: ['call'], message: `a point of kind "${d.level}" rests on the expert's own call, never a model's` });
    if (!MOVES[d.level].includes(d.instead)) ctx.addIssue({ code: 'custom', path: ['instead'], message: `"${d.instead}" is not a move of a point of kind "${d.level}" (${MOVES[d.level].join(', ')})` });
  });
export type PointDepth = z.infer<typeof PointDepthSchema>;

export const PointSchema = z
  .object({
    habit: z.string().min(1),
    target: z.string().min(1),
    question: z.string().min(1),
    notices: z.array(NoticeSchema).min(1).max(3),
    reveal: z.string().min(1),
    press: PressSchema.optional(),
    depth: PointDepthSchema.optional(),
    /**
     * The facts of the scenario this point's notices and reveal rely on, by id, in the scenario's order (Task 20, ruling R-T20-1): the
     * device's reading of the written text when the scenario is written (generate-checks.ts `reliedOn`). At the point the colleague gives
     * any of them the learner did not ask for, as the deciding fact is given. Absent on a reviewed or an own scenario and on one written
     * before it existed: nothing is given for it there.
     */
    relies: z.array(z.string().trim().min(1)).optional(),
    /** The neutral question is asked on this point, which is pressed in full. `basis`: the statement in full that holds here, when one does. */
    ask: z
      .strictObject({
        basis: z
          .strictObject({
            statement: z.string().trim().min(1),
            when: z.string().trim().min(1).max(DEPTH_TEXT_MAX),
            call: z.enum(['expert', 'confirmed', 'model']),
            placed: z.boolean(),
            placedConfirmed: z.literal(true).optional(),
            reworded: z.literal(true).optional(),
          })
          .superRefine((b, ctx) => {
            if (b.reworded === true && b.call !== 'confirmed') ctx.addIssue({ code: 'custom', path: ['reworded'], message: 'reworded is allowed only with a confirmed call' });
          })
          .optional(),
      })
      .optional(),
  })
  .refine((p) => p.ask === undefined || (p.depth === undefined && p.press === undefined), {
    message: 'a point that asks the neutral question has no depth and no press',
    path: ['ask'],
  })
  .refine((p) => p.depth === undefined || p.notices.length === 3, {
    message: 'a point where less is the call has exactly three notices',
    path: ['notices'],
  })
  .refine((p) => p.depth === undefined || p.press === undefined, {
    message: 'a point where less is the call has no press',
    path: ['press'],
  })
  .refine((p) => !p.press || p.press.notice < p.notices.length, {
    message: 'press.notice must name one of the point\'s notices',
    path: ['press', 'notice'],
  })
  .refine((p) => new Set(p.notices.map((n) => n.label.trim().toLowerCase())).size === p.notices.length, {
    message: 'the labels on one point must differ',
    path: ['notices'],
  });
export type Point = z.infer<typeof PointSchema>;

/** Indices into the sample point's notices: the specifics this scripted answer shows. */
const shows = z.array(z.number().int().min(0)).max(3);

export const SampleScriptSchema = z
  .object({
    point: z.number().int().min(0),
    answers: z.array(
      z.strictObject({
        label: z.string(),
        kind: z.enum(['hit', 'partial', 'unsure']),
        mentor: z.string(),
        shows,
        placement: RungSchema.optional(),
        why: z.string().min(1).optional(),
      }),
    ),
    nudge: z.string(),
    smaller: z.object({
      question: z.string(),
      answers: z.array(
        z.strictObject({ label: z.string(), kind: z.enum(['hit', 'unsure']), mentor: z.string(), shows }),
      ),
    }),
    reveal: z.string(),
    closing: z.string(),
  })
  .superRefine((m, ctx) => {
    const bad = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    m.answers.forEach((a, i) => {
      const at = (k: string) => ['answers', i, k];
      if (a.kind === 'hit') {
        if (!a.shows.includes(0)) bad(at('shows'), 'a hit shows the key notice (index 0)');
        if (!a.placement) bad(at('placement'), 'a hit carries a placement');
        if (!a.why) bad(at('why'), 'a hit carries a reason');
      } else {
        if (a.kind === 'partial' && a.shows.includes(0)) bad(at('shows'), 'a partial does not show the key notice (index 0)');
        if (a.kind === 'unsure' && a.shows.length > 0) bad(at('shows'), 'an unsure answer shows nothing');
        if (a.placement !== undefined) bad(at('placement'), 'only a hit carries a placement');
        if (a.why !== undefined) bad(at('why'), 'only a hit carries a reason');
      }
    });
    m.smaller.answers.forEach((a, i) => {
      if (a.kind === 'unsure' && a.shows.length > 0) bad(['smaller', 'answers', i, 'shows'], 'an unsure answer shows nothing');
    });
  });
export type SampleScript = z.infer<typeof SampleScriptSchema>;

const score = z.number().int().min(0).max(3);

/** The lead's teaching order, in cards/_order.json. Optional: without it the loader's fallback order serves. */
export const OrderSchema = z.strictObject({
  habits: z.array(z.string().min(1)),
  closes_with: z.string().min(1).nullable(),
  other_side: z.string().min(1).nullable(),
});
export type Order = z.infer<typeof OrderSchema>;

/** The most characters a learner may send as their own scenario. */
export const OWN_TEXT_MAX = 3000;

/** What an own scenario carries beyond a seed's shape: the learner's text and the mentor's reading of it. */
export const OwnBlockSchema = z.strictObject({
  /**
   * The learner's text as typed, cut at OWN_TEXT_MAX, exactly as it was sent after the notice (since 2026-11-23). An own
   * scenario stored before then holds the text as sent after the replacements the paste screen then made, placeholders
   * and all; it still opens, and the checks accept the placeholders it holds.
   */
  text: z.string().min(1).max(OWN_TEXT_MAX),
  restated: z.string().min(1).max(900),
  /** The facts the text states. */
  stated: z.array(z.string().min(1).max(300)).max(8),
  counsel: z.array(z.strictObject({ word: QuestionWordSchema, question: z.string().min(1).max(200), why: z.string().min(1).max(300) })).min(1).max(8),
  hypothetical: z.string().min(1).max(300),
});
export type OwnBlock = z.infer<typeof OwnBlockSchema>;

export const ScenarioSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    kind: z.enum(['routine', 'breaks_usual', 'contrast_pair', 'too_little_info', 'stakes']),
    level: LevelSchema,
    sizing: z.object({ stakes: score, complexity: score, reversibility: score, time: score }),
    ask: z.object({ name: z.string(), role: z.string(), text: z.string() }),
    brief: z.string(),
    suggestions: z.array(SuggestionSchema),
    facts: z.array(FactSchema),
    points: z.array(PointSchema).min(1),
    topics: z.array(z.string()),
    /** `relies`: the facts the good points rely on, by id, as a point's `relies` is read (absent where a point's is). */
    advise: z.object({ audience: z.string(), good_points: z.array(z.string()), relies: z.array(z.string().trim().min(1)).optional() }),
    variant: z.object({ changed_fact: z.string(), still_holds: z.boolean(), why: z.string() }),
    source: z.enum(['seed', 'generated', 'own']),
    own: OwnBlockSchema.optional(),
    /**
     * How many points the plan had when a model wrote this scenario's points; the number written is `points.length`, so
     * the difference is the points that could not be written. Absent where nothing was written by a model point by
     * point (a reviewed scenario, an own scenario) and on one stored before this field. Never shown to the learner.
     */
    points_planned: z.number().int().min(0).optional(),
    /**
     * The industry and the deal type of the plan a model wrote this scenario from, so that a look-alike with one fact turned can be
     * the same kind of deal in the same industry. Absent on a reviewed or an own scenario and on one written before these fields.
     */
    industry: z.string().min(1).optional(),
    deal_type: z.string().min(1).optional(),
    /**
     * The name of the learner's company and the name of the other side, as a written scenario's brief writes them, so that a look-alike
     * with one fact turned is the same matter between the same two companies. Absent on a reviewed or an own scenario, on one written
     * before these fields, and on one whose reply gave no name the brief holds. Never shown to the learner as a field.
     */
    company: z.string().min(1).optional(),
    other_side: z.string().min(1).optional(),
    generator_model: z.string().optional(),
    /**
     * The model that wrote the earlier scenario a written one was built on (its `generator_model`), when the writer was given that
     * scenario's text. Absent on every other scenario, on one whose earlier scenario records no model, and on one stored before this field.
     */
    earlier_model: z.string().min(1).optional(),
    reviewed: z.boolean(),
    /** Who reviewed a bundled scenario and when, as a card's provenance records it. Absent on one not reviewed, and on any written or own scenario. */
    reviewer: z.string().min(1).optional(),
    reviewed_on: z.string().min(1).optional(),
    sample: SampleScriptSchema.optional(),
    /** The facts of the situation the scenario is written in. */
    context: ContextSchema.optional(),
    /**
     * Present only where the situation could not be written with a fact telling what decides the point (at a level that tells it by a
     * fact), and was written with that circumstance in the brief instead. Absent on every other scenario and on one stored before it.
     */
    deciding_in: z.literal('brief').optional(),
    /** A look-alike: the one fact that differs from the scenario it resembles. */
    flipped: z.strictObject({ dimension: z.enum(DIMENSIONS as [Dimension, ...Dimension[]]), from: z.string().min(1), to: z.string().min(1) }).optional(),
  })
  .superRefine((s, ctx) => {
    const bad = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    if (s.source === 'own') {
      // An own scenario: the learner's text is the matter, so nothing about it is scripted or reviewed.
      if (!s.own) bad(['own'], 'an own scenario carries its own block');
      if (s.suggestions.length > 0) bad(['suggestions'], 'an own scenario has no suggestions');
      if (s.facts.length > 0) bad(['facts'], 'an own scenario has no facts');
      s.points.forEach((p, i) => {
        if (p.notices.length !== 1) bad(['points', i, 'notices'], 'a point of an own scenario has exactly one notice');
        if (p.press) bad(['points', i, 'press'], 'a point of an own scenario has no press');
      });
      if (s.sample) bad(['sample'], 'an own scenario has no sample');
      if (s.reviewed) bad(['reviewed'], 'an own scenario is never reviewed');
    } else {
      if (s.own) bad(['own'], `only an own scenario carries an own block; this one is ${s.source}`);
      const seen = new Set(s.suggestions.map((x) => x.word));
      if (s.suggestions.length !== 6 || seen.size !== 6) bad(['suggestions'], 'exactly one suggestion per question word is required');
    }
    // A fact a point or the good points rely on is one of the scenario's own.
    const factIds = new Set(s.facts.map((f) => f.id));
    s.points.forEach((p, i) => p.relies?.forEach((id, j) => void (!factIds.has(id) && bad(['points', i, 'relies', j], `"${id}" is not a fact of this scenario`))));
    s.points.forEach((p, i) => p.notices.forEach((n, k) => n.relies?.forEach((id, j) => void (!factIds.has(id) && bad(['points', i, 'notices', k, 'relies', j], `"${id}" is not a fact of this scenario`)))));
    s.advise.relies?.forEach((id, j) => void (!factIds.has(id) && bad(['advise', 'relies', j], `"${id}" is not a fact of this scenario`)));
    const less = s.points.filter((p) => p.depth !== undefined).length;
    if (less > ORCHESTRATION.lessPerSession) bad(['points'], `a scenario holds at most ${ORCHESTRATION.lessPerSession} points where less is the call; this one has ${less}`);
    const asking = s.points.filter((p) => p.ask !== undefined).length;
    if (asking > 1) bad(['points'], `a scenario holds at most one point that asks the neutral question; this one has ${asking}`);
    if (s.points.some((p) => p.ask?.basis !== undefined) && s.context === undefined) bad(['context'], 'a scenario with a point that gives its reason for pressing in full carries the context it is true in');
    if (less > 0 && s.context === undefined) bad(['context'], 'a scenario with a point where less is the call carries the context it is true in');
    if (s.deciding_in !== undefined && s.context === undefined) bad(['context'], 'a scenario written with its deciding circumstance in the brief carries the context it is true in');
    if (s.flipped) {
      const poles = CONTEXT_POLES[s.flipped.dimension] as readonly string[];
      for (const k of ['from', 'to'] as const) {
        if (!poles.includes(s.flipped[k])) bad(['flipped', k], `"${s.flipped[k]}" is not a pole of ${s.flipped.dimension}`);
      }
      if (s.flipped.from === s.flipped.to) bad(['flipped', 'to'], 'a flip names two different poles');
      if (s.context !== undefined && s.context[s.flipped.dimension] !== s.flipped.to) bad(['context', s.flipped.dimension], `a flip ends at ${s.flipped.to}, so the context's ${s.flipped.dimension} is ${s.flipped.to}`);
    }
    const cap = POINT_CAPS[s.level];
    if (s.points.length > cap) {
      bad(['points'], `a ${s.level} scenario holds at most ${cap} points; this one has ${s.points.length}`);
    }
  });
export type Scenario = z.infer<typeof ScenarioSchema>;
