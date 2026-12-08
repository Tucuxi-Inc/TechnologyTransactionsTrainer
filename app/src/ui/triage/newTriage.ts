// A new triage record, as the start screen keeps it (draft triage, Task 16): before the notice, holding the document's text and sections
// or the typed question, with no consent, no reading and nothing sent. The record is checked against its schema before it is kept.
import type { Level } from '@/content/schema';
import { deviceTitle } from '@/engine/own/read';
import type { DocSection } from '@/engine/triage/sections';
import { TriageSchema, type ProductContext, type Triage } from '@/engine/triage/types';
import type { Provider } from '@/provider/types';

const EMPTY = (now: number) =>
  ({
    step: 'read',
    consent: null,
    reading: null,
    context: null,
    hidden: { areas: [], answered: {}, skipped: [], dismissed: [], chunksRead: 0, chunksTotal: 0 },
    issues: [],
    order: [],
    turns: [],
    sweepDone: false,
    advice: null,
    calls: {},
    startedAt: now,
    updatedAt: now,
  }) as const;

/** A file's title: its name without its extension. */
export const fileTitle = (name: string): string => name.trim().replace(/\.[^.\s]+$/, '') || name;

/**
 * An uploaded document's triage. It is kept as a draft agreement until the first reading says which kind it is (`readStructure`'s
 * `docKind`); the learner can change it at the read step.
 */
export function documentTriage(id: string, level: Level, file: { name: string; docText: string; sections: DocSection[] }, now: number): Triage {
  return TriageSchema.parse({ ...EMPTY(now), id, kind: 'draft', title: fileTitle(file.name), level, source: file });
}

/** A typed question's triage, titled by its first sentence cut to 80 characters (`deviceTitle`). */
export function questionTriage(id: string, level: Level, question: string, now: number): Triage {
  return TriageSchema.parse({ ...EMPTY(now), id, kind: 'question', title: deviceTitle(question), level, source: { question } });
}

/** The triage with the notice accepted for this provider and model, now. */
export const withConsent = (t: Triage, p: Pick<Provider, 'id' | 'model'>, at: number): Triage => ({
  ...t,
  consent: { provider: p.id, model: p.model, at },
  updatedAt: at,
});

/**
 * A product document's context before the context step: every field blank, with the document's own words for the product questions
 * (`prefillOf`) kept in `fromDoc`, so the context step can show them without asking again.
 */
export const productContextFrom = (fromDoc: ProductContext['fromDoc']): ProductContext => ({
  does: '',
  dataFlow: '',
  users: '',
  aim: '',
  stage: null,
  poles: {},
  audience: null,
  sector: null,
  sectorNote: '',
  regions: '',
  fromDoc,
});
