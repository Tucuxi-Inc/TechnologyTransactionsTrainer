// The triage record (draft triage, Task 4): a draft agreement, a product document or a typed product-counsel question, worked
// through in steps and kept on the device in IndexedDB (store/db.ts, store `triages`). Engine code: it imports no UI. The schema is
// strict throughout, so a record with a key this build does not know is refused rather than half read.
import { z } from 'zod';
import { CONTEXT_POLES, type Context } from '@/content/context-poles';
import { LevelSchema, type Level } from '@/content/schema';
import type { Help } from '@/engine/session';
import type { Purpose } from '@/provider/types';
import { QUOTE_MAX, type DocQuote, type DocSection } from './sections';

export type DraftCall = 'fight' | 'trade' | 'accept' | 'let_go';
export type ProductCall = 'fine' | 'change' | 'after_launch' | 'hold';
export type TriageStep = 'read' | 'context' | 'sweep' | 'sort' | 'depth' | 'reflect' | 'done';
export interface Consent { provider: 'anthropic' | 'ollama' | 'scripted'; model: string; at: number }
export interface DealContext { side: 'customer' | 'vendor' | 'other'; sideNote: string; needs: string; value: string; poles: Partial<Context> }
export type ProductField = 'does' | 'dataFlow' | 'users' | 'aim';
export type Audience = 'consumer' | 'business' | 'both';
export const SECTORS = ['general', 'health', 'finance', 'employment', 'education', 'insurance', 'government', 'other'] as const;
export interface ProductContext {
  does: string;
  dataFlow: string;
  users: string;
  aim: string;
  stage: 'idea' | 'building' | 'about_to_launch' | null;
  poles: Partial<Context>;
  /** Audience, sector and stage are required before the sweep (Task 11); regions may stay blank. */
  audience: Audience | null;
  sector: (typeof SECTORS)[number] | null;
  /** At most SETTING_TEXT_MAX characters. */
  sectorNote: string;
  /** Where it launches, at most SETTING_TEXT_MAX characters; may stay blank. */
  regions: string;
  /** The document's own words a field was prefilled from; a field absent here is one "The document doesn't say". */
  fromDoc: Partial<Record<ProductField, DocQuote>>;
}
export interface HiddenArea { id: string; section: string; kind: string; quote: string; why: string }
/** Something the document or question leaves out: the learner's topic, and their question for the team or the other side. */
export interface Gap { topic: string; question: string }
export interface Press {
  question: string;
  weighs: string;
  reply: string | null;
  at: number;
  /** The issue's call when the press was made, so the read-back can tell a call kept from one changed. Absent on the advice press and on a record written before it. */
  callAtPress?: DraftCall | ProductCall;
}
export interface Issue {
  id: string;
  title: string;
  /** The learner's area: a DRAFT_KINDS or PRODUCT_KINDS id. */
  area: string;
  /** Exactly one of quote, fact and gap is set; fact (an index into the reading's facts) on a question only; for a gap, title === gap.topic. */
  quote: DocQuote | null;
  fact: number | null;
  gap: Gap | null;
  call: DraftCall | ProductCall | null;
  reason: string;
  /** For a product call, the change required. */
  ask: string;
  /** For a product call, the lighter change or alternative that still meets the team's goal. */
  fallback: string;
  /** Product only. */
  undoable: boolean | null;
  undoReason: string;
  specialist: string | null;
  /** Product only: what a change or hold costs the team, in the learner's words. */
  cost: string;
  habits: string[];
  help: (Help | 'show')[];
  press: Press | null;
  depth: { scenarioId: string; sessionId: string } | null;
  revisedAfterDepth: boolean;
}
export interface Triage {
  id: string;
  /** 'product' is an uploaded product document. */
  kind: 'draft' | 'product' | 'question';
  title: string;
  level: Level;
  step: TriageStep;
  source: { name: string; docText: string; sections: DocSection[] } | { question: string };
  consent: Consent | null;
  reading:
    | { agreement: string; parties: { name: string; role: string }[]; parts: { title: string; sections: string[] }[] }
    | { product: string; parts: { title: string; sections: string[] }[] }
    | { facts: string[]; restated: string }
    | null;
  context: DealContext | ProductContext | null;
  /**
   * The mentor's hidden reading: never shown as a finding, never on the list, never in the issues list's export. `answered`: topic id →
   * the quote that answers it (for a question, the quoted words of the question itself). `skipped`: indexes of chunks that failed after
   * re-asks. `dismissed`: topic ids the learner said the document does address (Task 17).
   */
  hidden: { areas: HiddenArea[]; answered: Record<string, DocQuote | string>; skipped: number[]; dismissed: string[]; chunksRead: number; chunksTotal: number };
  issues: Issue[];
  order: string[];
  /**
   * The mentor's lines. A sweep's coach turn may carry `target` (Task 9: `area:<hidden area id>` or `silence:<topic id>`, so no target
   * is coached twice) and `help` (the sweep's help button that asked for it). Both optional, so a record written before them reads.
   */
  turns: { at: number; text: string; kind: 'coach' | 'press'; target?: string; help?: Help | 'show' }[];
  /** The sweep's help buttons, in the order pressed (Task 9); counted on the record, never on the habit map. Absent: none. */
  sweepHelp?: (Help | 'show')[];
  sweepDone: boolean;
  advice: { overall: 'as_envisioned' | 'with_changes' | 'not_yet'; text: string } | null;
  /**
   * A typed question the mentor read as too thin to work with (Task 21): the read step offers the question to edit and sends nothing
   * again on its own. Editing the question clears it. Absent: not read as thin.
   */
  thin?: true;
  calls: Partial<Record<Purpose, number>>;
  startedAt: number;
  updatedAt: number;
}

/** The most issues a triage holds. */
export const ISSUES_MAX = 60;
/** The most characters of an issue's reason, ask, fallback and cost. */
export const ISSUE_TEXT_MAX = 600;
/** The most characters of a gap's topic (the learner's words). */
export const GAP_TOPIC_MAX = 120;
/** The most characters of a gap's question. */
export const GAP_QUESTION_MAX = 300;
/** The most characters of a product context's sector note and regions. */
export const SETTING_TEXT_MAX = 120;

/** The steps at which the issues list is shown and can be exported (spec §6.8: once the sort has begun). Home's Export and the list's own. */
export const ISSUES_LIST_FROM: ReadonlySet<TriageStep> = new Set(['sort', 'depth', 'reflect', 'done']);

/** A product document and a question share the product-counsel calls and advice (§6.10); a draft agreement does not. */
export const productLens = (t: Pick<Triage, 'kind'>): boolean => t.kind !== 'draft';

const count = z.number().int().nonnegative();

const DocQuoteSchema = z.strictObject({ sectionId: z.string().min(1), start: count, end: count, text: z.string().min(1).max(QUOTE_MAX) });
const DocSectionSchema = z.strictObject({ id: z.string().min(1), number: z.string().nullable(), heading: z.string(), text: z.string(), start: count, end: count });

/** Some of a situation's facts, each a pole of its own dimension, and nothing else. */
const PolesSchema = z.strictObject({
  stakes: z.enum(CONTEXT_POLES.stakes).optional(),
  complexity: z.enum(CONTEXT_POLES.complexity).optional(),
  reversibility: z.enum(CONTEXT_POLES.reversibility).optional(),
  time: z.enum(CONTEXT_POLES.time).optional(),
  leverage: z.enum(CONTEXT_POLES.leverage).optional(),
  resources: z.enum(CONTEXT_POLES.resources).optional(),
  relationship: z.enum(CONTEXT_POLES.relationship).optional(),
  watching: z.enum(CONTEXT_POLES.watching).optional(),
});

const DealContextSchema = z.strictObject({
  side: z.enum(['customer', 'vendor', 'other']),
  sideNote: z.string(),
  needs: z.string(),
  value: z.string(),
  poles: PolesSchema,
});

const ProductContextSchema = z.strictObject({
  does: z.string(),
  dataFlow: z.string(),
  users: z.string(),
  aim: z.string(),
  stage: z.enum(['idea', 'building', 'about_to_launch']).nullable(),
  poles: PolesSchema,
  audience: z.enum(['consumer', 'business', 'both']).nullable(),
  sector: z.enum(SECTORS).nullable(),
  sectorNote: z.string().max(SETTING_TEXT_MAX),
  regions: z.string().max(SETTING_TEXT_MAX),
  fromDoc: z.strictObject({
    does: DocQuoteSchema.optional(),
    dataFlow: DocQuoteSchema.optional(),
    users: DocQuoteSchema.optional(),
    aim: DocQuoteSchema.optional(),
  }),
});

const CallSchema = z.enum(['fight', 'trade', 'accept', 'let_go', 'fine', 'change', 'after_launch', 'hold']);
const issueText = z.string().max(ISSUE_TEXT_MAX);

const IssueSchema = z
  .strictObject({
    id: z.string().min(1),
    title: z.string().min(1),
    area: z.string().min(1),
    quote: DocQuoteSchema.nullable(),
    fact: count.nullable(),
    gap: z.strictObject({ topic: z.string().min(1).max(GAP_TOPIC_MAX), question: z.string().max(GAP_QUESTION_MAX) }).nullable(),
    call: CallSchema.nullable(),
    reason: issueText,
    ask: issueText,
    fallback: issueText,
    undoable: z.boolean().nullable(),
    undoReason: z.string(),
    specialist: z.string().nullable(),
    cost: issueText,
    habits: z.array(z.string()),
    help: z.array(z.enum(['nudge', 'smaller', 'show'])),
    press: z.strictObject({ question: z.string(), weighs: z.string(), reply: z.string().nullable(), at: z.number(), callAtPress: CallSchema.optional() }).nullable(),
    depth: z.strictObject({ scenarioId: z.string().min(1), sessionId: z.string().min(1) }).nullable(),
    revisedAfterDepth: z.boolean(),
  })
  .superRefine((issue, ctx) => {
    const tied = [issue.quote, issue.fact, issue.gap].filter((x) => x !== null).length;
    if (tied !== 1) ctx.addIssue({ code: 'custom', message: 'An issue is tied to exactly one of a quote, a fact and a gap.' });
    if (issue.gap !== null && issue.title !== issue.gap.topic) {
      ctx.addIssue({ code: 'custom', path: ['title'], message: "A gap's title is its topic." });
    }
  });

const partsSchema = z.array(z.strictObject({ title: z.string(), sections: z.array(z.string()) }));

const ReadingSchema = z.union([
  z.strictObject({ agreement: z.string(), parties: z.array(z.strictObject({ name: z.string(), role: z.string() })), parts: partsSchema }),
  z.strictObject({ product: z.string(), parts: partsSchema }),
  z.strictObject({ facts: z.array(z.string()), restated: z.string() }),
]);

export const TriageSchema: z.ZodType<Triage> = z
  .strictObject({
    id: z.string().min(1),
    kind: z.enum(['draft', 'product', 'question']),
    title: z.string(),
    level: LevelSchema,
    step: z.enum(['read', 'context', 'sweep', 'sort', 'depth', 'reflect', 'done']),
    source: z.union([
      z.strictObject({ name: z.string(), docText: z.string(), sections: z.array(DocSectionSchema) }),
      z.strictObject({ question: z.string() }),
    ]),
    consent: z.strictObject({ provider: z.enum(['anthropic', 'ollama', 'scripted']), model: z.string(), at: z.number() }).nullable(),
    reading: ReadingSchema.nullable(),
    context: z.union([DealContextSchema, ProductContextSchema]).nullable(),
    hidden: z.strictObject({
      areas: z.array(z.strictObject({ id: z.string(), section: z.string(), kind: z.string(), quote: z.string(), why: z.string() })),
      answered: z.record(z.string(), z.union([DocQuoteSchema, z.string()])),
      skipped: z.array(count),
      dismissed: z.array(z.string()),
      chunksRead: count,
      chunksTotal: count,
    }),
    issues: z.array(IssueSchema).max(ISSUES_MAX),
    order: z.array(z.string()),
    turns: z.array(z.strictObject({
      at: z.number(), text: z.string(), kind: z.enum(['coach', 'press']),
      target: z.string().optional(), help: z.enum(['nudge', 'smaller', 'show']).optional(),
    })),
    sweepHelp: z.array(z.enum(['nudge', 'smaller', 'show'])).optional(),
    sweepDone: z.boolean(),
    advice: z.strictObject({ overall: z.enum(['as_envisioned', 'with_changes', 'not_yet']), text: z.string() }).nullable(),
    thin: z.literal(true).optional(),
    calls: z.record(z.string(), count),
    startedAt: z.number(),
    updatedAt: z.number(),
  })
  .superRefine((t, ctx) => {
    if ((t.kind === 'question') !== 'question' in t.source) {
      ctx.addIssue({ code: 'custom', path: ['source'], message: 'A question is typed; a draft or product document is uploaded.' });
    }
    t.issues.forEach((issue, i) => {
      if (issue.fact !== null && t.kind !== 'question') {
        ctx.addIssue({ code: 'custom', path: ['issues', i, 'fact'], message: 'Only a question has facts to tie an issue to.' });
      }
    });
  });
