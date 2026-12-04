// The trigger marks of the expert's orchestration file (cards/orchestration.json). The app's build reads the file
// (vite-card-index.ts), checks it whole and keeps the marks and, through orchestration-index.ts, the depth statements; the
// measuring runner takes the marks the same way from the cards on disk. No branch, self-question or pair goes further than this.
// Relative imports only, so the Vite config can bundle it.
// Build side only: the app at run time reads the marks through marks.ts, which imports nothing of the schema by value.
import { checkOrchestration, OrchestrationSchema } from './orchestration.ts';
import type { OrchestrationCards, TriggerMark } from './orchestration.ts';
import { isTeaching } from './compact.ts';
import type { CompactCard } from './compact.ts';
import type { TriggerMarks } from './marks.ts';

export type { TriggerMarks } from './marks.ts';

/** What the orchestration check needs, from the cards' compact entries: the teachable habit cards with their lines, and the topics. */
export function orchestrationCardsOf(compact: Iterable<CompactCard>): OrchestrationCards {
  const all = [...compact];
  return {
    teachable: () => all.filter(isTeaching).map((c) => ({ id: c.id, when_to_use: c.when_to_use ?? [] })),
    topics: () => all.filter((c) => c.kind === 'topic' && c.sample_only !== true).map((c) => ({ id: c.id })),
  };
}

/**
 * The marks in an orchestration file, taken only when the whole file passes checkOrchestration against these cards; otherwise
 * none, and the problems (a set that fails is never applied in part). A card whose lines are all unmarked is left out. Each
 * mark is copied with its two fields alone.
 */
export function marksFrom(raw: unknown, cards: OrchestrationCards): { marks: TriggerMarks; problems: string[] } {
  const problems = checkOrchestration(raw, cards);
  if (problems.length > 0) return { marks: {}, problems };
  const file = OrchestrationSchema.parse(raw);
  const marks: Record<string, (TriggerMark | null)[]> = {};
  for (const t of file.triggers ?? []) {
    if (t.when_to_use.every((m) => m === null)) continue;
    marks[t.card] = t.when_to_use.map((m) => (m === null ? null : { ...(m.kind !== undefined ? { kind: m.kind } : {}), ...(m.mixed !== undefined ? { mixed: m.mixed } : {}) }));
  }
  return { marks, problems: [] };
}
