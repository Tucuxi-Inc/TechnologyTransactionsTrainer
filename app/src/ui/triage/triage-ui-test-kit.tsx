// Test support for the triage's context and sweep screens (draft triage, Task 17), imported by tests only: the word list, the test
// catalog, a draft read in two chunks, and the triage screen with its step views, shown over a store. Nothing the app ships imports it.
import { fireEvent, render, screen } from '@testing-library/react';
import { catalogOf } from '@/content/catalog';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { issueChunks } from '@/engine/triage/issues';
import { splitSections } from '@/engine/triage/sections';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import { DOCUMENT_LABEL } from '@/ui/copy-batch-14';
import { TriageFlow } from './TriageFlow';

export const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
export const catalog = catalogOf(testContent());

/** A hidden reading not yet begun. */
export const UNREAD: Triage['hidden'] = { areas: [], answered: {}, skipped: [], dismissed: [], chunksRead: 0, chunksTotal: 0 };

/** The words of the two-chunk draft's sections that a test quotes. */
export const TWO_CHUNK = {
  fees: 'Customer will pay each invoice within thirty days of receiving it.',
  term: 'Either party may end this Agreement on ninety days written notice.',
};

/**
 * The kit's draft, at the sweep, built on a document of two long sections ("1. Fees" and "2. Term"), each too long to share a chunk with
 * the other, so its hidden reading takes two calls. Nothing of the reading is done yet.
 */
export function twoChunkDraft(): Triage {
  const pad = (n: number) => Array.from({ length: 40 }, (_, i) => `Filler clause ${n}.${i + 1} says the parties keep the records this part needs.`);
  const lines = ['1. Fees', TWO_CHUNK.fees, ...pad(1), '2. Term', TWO_CHUNK.term, ...pad(2)].map((text) => ({ text, page: null, number: null, heading: false }));
  const { docText, sections } = splitSections(lines);
  const t: Triage = {
    ...TRIAGE, id: 'tri-two-chunk', step: 'sweep', sweepDone: false, issues: [], order: [], turns: [],
    source: { name: 'two-chunk.docx', docText, sections }, hidden: UNREAD,
  };
  if (issueChunks(t).length !== 2) throw new Error(`The two-chunk draft reads in ${issueChunks(t).length} chunks.`);
  return t;
}

/** The text node of a shown section's text, by the section's accessible name (its number and heading). */
export const sectionText = (name: string): Text => screen.getByRole('region', { name }).querySelector('[data-text]')!.firstChild as Text;

/** Selects `words` where they stand in a shown section's text, as a learner's drag would, and lets go. */
export function selectWords(node: Text, words: string) {
  const at = node.data.indexOf(words);
  if (at < 0) throw new Error(`Not shown in that section: ${words}`);
  const r = document.createRange();
  r.setStart(node, at);
  r.setEnd(node, at + words.length);
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
  fireEvent.mouseUp(screen.getByRole('region', { name: DOCUMENT_LABEL }));
}

/** The triage screen with its step views, over `store`, for the triage kept under `id`; its word list given at once. */
export function showFlow(store: Store, p: Provider, id: string) {
  const onExit = vi.fn();
  const view = render(<TriageFlow store={store} catalog={catalog} provider={p} triageId={id} onExit={onExit} loadVocabulary={async () => V} />);
  return { onExit, ...view };
}
