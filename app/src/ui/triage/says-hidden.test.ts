// An answer's `says` (the silences fix) is part of the hidden reading's reply only: the runner keeps nothing of it, so the stored triage,
// what the screens read and the issues list's export carry none of it. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { strFromU8, unzipSync } from 'fflate';
import { issuesDocx } from '@/doc/export-docx';
import { issuesMarkdown } from '@/doc/export-md';
import type { DocLine } from '@/doc/types';
import { asCleared, PRODUCT_TRIAGE } from '@/engine/triage/triage-test-kit';
import { chunkSections, splitSections } from '@/engine/triage/sections';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { EXPORT_LABELS } from '@/ui/copy-batch-13';
import { freshStore } from '@/ui/session/session-test-kit';
import { runHidden } from './hiddenRunner';
import { V } from './triage-ui-test-kit';

const line = (text: string): DocLine => ({ text, page: null, number: null, heading: false });
/** Every object key at any depth of a value. */
const keysOf = (v: unknown): string[] =>
  typeof v !== 'object' || v === null ? [] : Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]);

const SAYS = 'opt in to these texts on the checkout page';

function plan(): Triage {
  const { docText, sections } = splitSections([
    line('1. Messages'),
    line('The app texts shoppers at each step of the delivery. Shoppers opt in to these texts on the checkout page.'),
  ]);
  return {
    ...PRODUCT_TRIAGE, id: 'tri-says', source: { name: 'plan.docx', docText, sections },
    hidden: { areas: [], answered: {}, skipped: [], dismissed: [], chunksRead: 0, chunksTotal: chunkSections(sections).length },
  };
}

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

test('"says" is checked and dropped: the stored triage holds the answer as a quote alone, and the export carries none of it', async () => {
  const t = plan();
  await store.saveTriage(t);
  const s1 = (t.source as { sections: { id: string }[] }).sections[0].id;
  const p = new ScriptedProvider([{
    purpose: 'read_issues',
    reply: { areas: [], answers: [{ topic: 'messaging_consent', section: s1, quote: 'Shoppers opt in to these texts on the checkout page', says: SAYS }] },
  }]);
  await runHidden(store, p, asCleared({ triageId: t.id, provider: 'scripted', model: 'scripted' }), t.id, V, new AbortController().signal);
  const saved = (await store.getTriage<Triage>(t.id))!;
  expect(Object.keys(saved.hidden.answered)).toEqual(['messaging_consent']); // the answer was kept
  expect(keysOf(saved)).not.toContain('says');
  expect(issuesMarkdown(saved, EXPORT_LABELS, 'LINE')).not.toContain(SAYS);
  const docx = unzipSync(issuesDocx(saved, EXPORT_LABELS, 'LINE'));
  for (const [name, bytes] of Object.entries(docx)) expect(strFromU8(bytes), name).not.toContain(SAYS);
}); // fails if the runner or readIssuesChunk keeps "says" on the answer, or the export reads the hidden reading's answers
