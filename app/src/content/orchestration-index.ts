// The depth statements of the expert's orchestration file (cards/orchestration.json), as the build gives them to the app: a
// small index (ids, tags, whose call; no text) served with the card index, and each habit's statement texts, which the build
// serves as that habit's own chunk (vite-card-index.ts). Nothing of the file is taken unless the whole file passes its check.
// Relative imports only, so the Vite config can bundle it.
// Build side only: the app at run time reads the index and the prose through depth.ts, which imports nothing of the schema by
// value. No run-time module imports this one by value.
import { callFrom, checkOrchestration, detailOf, EMPTY_MARK_MESSAGE, OrchestrationSchema, placementFrom } from './orchestration.ts';
import type { OrchestrationCards } from './orchestration.ts';
import type { DepthEntry, DepthIndex, DepthProse } from './depth.ts';

export type { DepthEntry, DepthIndex, DepthLevel, DepthProse } from './depth.ts';
export { packDepth } from './depth.ts';

/**
 * The app's own id for a depth statement: the text after the last "." of the file's id (the whole id when it has none). The
 * file's ids are the card tool's convention and hold the schema's list names, which never reach the browser; the app's id does
 * not. Anything that joins an app id back to the file matches on "the file's id ends with `.` + the app id".
 */
export function appId(fileId: string): string {
  return fileId.slice(fileId.lastIndexOf('.') + 1);
}

/** The schema's own words, which an app id may not hold (scripts/check-bundle.mjs fails a dist/ holding any of the first six). */
const SCHEMA_WORDS = ['calls_it_in', 'self_questions', 'in_full_when', 'not_at_all_when', 'note_for_later', EMPTY_MARK_MESSAGE, 'lightly_when'];

/** Problems with the app ids of a file's depth statements: one empty, one holding a schema word, or two the same. */
function appIdProblems(depth: { card: string; in_full_when: { id: string }[]; lightly_when: { id: string }[]; not_at_all_when: { id: string }[] }[]): string[] {
  const problems: string[] = [];
  const first = new Map<string, string>();
  for (const d of depth) {
    for (const [part, list] of [['in_full_when', d.in_full_when], ['lightly_when', d.lightly_when], ['not_at_all_when', d.not_at_all_when]] as const) {
      list.forEach((s, i) => {
        const where = `depth[${d.card}] ${part}[${i}] "${s.id}"`;
        const id = appId(s.id);
        if (id.trim() === '') return void problems.push(`${where}: the app's id for it (the text after the last ".") is empty`);
        const word = SCHEMA_WORDS.find((w) => id.includes(w));
        if (word !== undefined) return void problems.push(`${where}: the app's id for it, "${id}", holds the schema's word "${word}"`);
        const seen = first.get(id);
        if (seen !== undefined) problems.push(`${where}: the app's id for it, "${id}", is also the app's id for ${seen}`);
        else first.set(id, where);
      });
    }
  }
  return problems;
}

/**
 * The depth index and each habit's prose (by habit card id, then statement id) in an orchestration file, taken only when the
 * whole file passes checkOrchestration against these cards; otherwise none, and the problems (a file that fails is never used
 * in part), or whose statements' app ids (appId) are empty, hold a schema word or are shared. A habit with no depth entry is
 * absent. Ids in the index and the prose are app ids. Entries keep the file's order: in full, then lightly, then not at all.
 */
export function depthFrom(raw: unknown, cards: OrchestrationCards): { index: DepthIndex; prose: Record<string, Record<string, DepthProse>>; problems: string[] } {
  const problems = checkOrchestration(raw, cards);
  if (problems.length > 0) return { index: {}, prose: {}, problems };
  const file = OrchestrationSchema.parse(raw);
  const idProblems = appIdProblems(file.depth);
  if (idProblems.length > 0) return { index: {}, prose: {}, problems: idProblems };
  const index: Record<string, DepthEntry[]> = {};
  const prose: Record<string, Record<string, DepthProse>> = {};
  for (const d of file.depth) {
    const entries: DepthEntry[] = [];
    const words: Record<string, DepthProse> = {};
    type Stated = { id: string; tags: DepthEntry['tags']; from: 'expert' | 'model'; confirmed?: true; reworded_at_review?: true; detail_from?: 'expert' | 'model'; detail_confirmed?: true; detail_reworded_at_review?: true; placement_from?: 'model'; placement_confirmed?: true };
    // The fields of an entry that every statement has, then the two marks of the lead's review, present only where the file sets them.
    const base = (s: Stated): Omit<DepthEntry, 'level' | 'instead'> => ({
      id: appId(s.id),
      tags: s.tags.map((t) => ({ ...t })),
      call: callFrom(s),
      detail: detailOf(s),
      placed: placementFrom(s) === 'model',
      ...(placementFrom(s) === 'model' && s.placement_confirmed === true ? { placedConfirmed: true as const } : {}),
      ...(s.reworded_at_review === true ? { reworded: true as const } : {}),
      ...(s.detail_reworded_at_review === true ? { detailReworded: true as const } : {}),
    });
    // The lead's own notes on a statement, copied as the file holds them, only where he wrote some; they go with the words, never the index.
    const notes = (s: { expert_note?: string[] }) => (s.expert_note !== undefined ? { expertNote: [...s.expert_note] } : {});
    for (const s of d.in_full_when) {
      const b = base(s);
      entries.push({ ...b, level: 'full' });
      words[b.id] = { when: s.text, ...notes(s) };
    }
    for (const s of d.lightly_when) {
      const b = base(s);
      entries.push({ ...b, level: 'lightly' });
      words[b.id] = { when: s.text, does: s.does, ...notes(s) };
    }
    for (const s of d.not_at_all_when) {
      const b = base(s);
      // The mark that an accepting statement keeps something (the check refuses it anywhere else); who made the reading is not carried.
      entries.push({ ...b, level: 'none', instead: s.instead, ...(s.keeps_an_ask === true ? { keepsAnAsk: true as const } : {}) });
      words[b.id] = { when: s.text, instead: s.instead, insteadSays: s.instead_says, givesUp: s.gives_up, noteForLater: s.note_for_later, ...notes(s) };
    }
    // checkOrchestration refuses an entry whose three lists are all empty, so every habit here has at least one statement.
    index[d.card] = entries;
    prose[d.card] = words;
  }
  return { index, prose, problems: [] };
}
