// The hidden reading's runner (draft triage, Task 17): one chunk at a time, each saved as it is read (ruling R12), stopping on abort.
// Every provider here is scripted.
import 'fake-indexeddb/auto';
import { asCleared, anIssue, quoteOf } from '@/engine/triage/triage-test-kit';
import { silences } from '@/engine/triage/issues';
import type { DocSection } from '@/engine/triage/sections';
import { DRAFT_TOPICS } from '@/engine/triage/topics';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, ScriptGates, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { freshStore } from '@/ui/session/session-test-kit';
import { runHidden } from './hiddenRunner';
import { TWO_CHUNK, twoChunkDraft, V } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const cleared = (t: Triage) => asCleared({ triageId: t.id, provider: 'scripted', model: 'scripted' });
const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const chunk = (reply: unknown, gate?: string): ScriptEntry => ({ purpose: 'read_issues', reply, ...(gate ? { gate } : {}) });
const ids = (t: Triage) => ('sections' in t.source ? t.source.sections.map((s) => s.id) : []);

/** Chunk 0 (the fees) notes one area and answers `money`; chunk 1 (the term) notes one area and answers `money` again and `term_and_exit`. */
function replies(t: Triage) {
  const [s1, s2] = ids(t);
  return [
    { areas: [{ section: s1, kind: 'money', quote: TWO_CHUNK.fees, why: 'Thirty days is short for the customer.' }], answers: [{ topic: 'money', section: s1, quote: TWO_CHUNK.fees, says: TWO_CHUNK.fees }] },
    {
      areas: [{ section: s2, kind: 'term_and_exit', quote: TWO_CHUNK.term, why: 'Ninety days ties the customer in.' }],
      answers: [{ topic: 'money', section: s2, quote: TWO_CHUNK.term, says: TWO_CHUNK.term }, { topic: 'term_and_exit', section: s2, quote: TWO_CHUNK.term, says: TWO_CHUNK.term }],
    },
  ];
}

describe('runHidden', () => {
  test('each chunk is saved as it is read: its areas appended, the first answer for a topic kept, chunksRead advanced, chunksTotal set', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const gates = new ScriptGates();
    const [r0, r1] = replies(t);
    const p = new ScriptedProvider([chunk(r0), chunk(r1, 'second')], { gates });
    const run = runHidden(store, p, cleared(t), t.id, V, new AbortController().signal);

    // The first chunk is kept before the second is answered.
    await vi.waitFor(() => expect(p.calls).toHaveLength(2));
    const mid = await saved(t.id);
    expect(mid.hidden).toMatchObject({ chunksRead: 1, chunksTotal: 2, skipped: [] });
    expect(mid.hidden.areas.map((a) => a.id)).toEqual(['c0-1']);
    gates.open('second');
    await run;

    const after = await saved(t.id);
    const { docText, sections } = after.source as { docText: string; sections: DocSection[] };
    expect(after.hidden.areas.map((a) => [a.id, a.quote])).toEqual([['c0-1', TWO_CHUNK.fees], ['c1-1', TWO_CHUNK.term]]);
    // Each answer is the first one read, as the document's own words at their place (the quote's closing stop is not part of the span).
    const words = (s: string) => quoteOf(docText, sections, s.replace(/\.$/, ''));
    expect(after.hidden.answered).toEqual({ money: words(TWO_CHUNK.fees), term_and_exit: words(TWO_CHUNK.term) });
    expect(after.hidden).toMatchObject({ chunksRead: 2, chunksTotal: 2, skipped: [] });
    expect(after.calls.read_issues).toBe(2);
    // The reading is complete, so the silences are the agreement's areas nothing answered.
    expect(silences(after).map((x) => x.id)).toEqual(DRAFT_TOPICS.map((x) => x.id).filter((id) => id !== 'money' && id !== 'term_and_exit'));
    expect(p.calls).toHaveLength(2);
  }); // fails if a chunk is not saved before the next is read, if a later answer replaces the first, or chunksTotal is left at 0

  test('an unusable chunk is recorded as skipped and the reading goes on, so no silence is claimed', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const [s1] = ids(t);
    const refused = { areas: [{ section: s1, kind: 'money', quote: 'words this section never says at all', why: 'It matters.' }], answers: [] };
    const [, r1] = replies(t);
    const p = new ScriptedProvider([chunk(refused), chunk(refused), chunk(refused), chunk(r1)]);
    await runHidden(store, p, cleared(t), t.id, V, new AbortController().signal);
    const after = await saved(t.id);
    expect(after.hidden).toMatchObject({ chunksRead: 2, chunksTotal: 2, skipped: [0] });
    expect(after.hidden.areas.map((a) => a.id)).toEqual(['c1-1']);
    expect(silences(after)).toEqual([]);
    expect(after.calls.read_issues).toBe(4);
  }); // fails if an unusable chunk stops the reading, or is advanced past without being recorded as skipped

  test('a chunk that fails for want of the provider stops the reading where it is, with the call counted', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const p = new ScriptedProvider([chunk({ fail: 'network' })]);
    await runHidden(store, p, cleared(t), t.id, V, new AbortController().signal);
    const after = await saved(t.id);
    expect(after.hidden).toMatchObject({ chunksRead: 0, chunksTotal: 0, skipped: [] });
    expect(after.calls.read_issues).toBe(1);
    expect(p.calls).toHaveLength(1);
  }); // fails if a network failure is taken for an unreadable chunk and skipped

  test('what the learner saved while a chunk was read is kept: the chunk is merged into the triage as kept', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const gates = new ScriptGates();
    const [r0] = replies(t);
    const p = new ScriptedProvider([chunk(r0, 'first'), chunk({ fail: 'network' })], { gates });
    const run = runHidden(store, p, cleared(t), t.id, V, new AbortController().signal);
    await vi.waitFor(() => expect(p.calls).toHaveLength(1));
    const { docText, sections } = t.source as { docText: string; sections: DocSection[] };
    const issue = anIssue({ id: 'learner-1', title: 'Thirty days to pay', area: 'money', quote: quoteOf(docText, sections, TWO_CHUNK.fees) });
    // An answer for `money` kept meanwhile is the first one, and stays: the chunk's own answer for it does not replace it.
    const first = quoteOf(docText, sections, 'Customer will pay each invoice');
    const withIssue: Triage = { ...t, issues: [issue], order: [issue.id], hidden: { ...t.hidden, answered: { money: first } }, updatedAt: t.updatedAt + 1 };
    await store.saveTriage(withIssue);
    gates.open('first');
    await run;
    const after = await saved(t.id);
    expect(after.issues.map((i) => i.id)).toEqual(['learner-1']);
    expect(after.hidden.chunksRead).toBe(1);
    expect(after.hidden.answered).toEqual({ money: first });
  }); // fails if the runner saves the copy of the triage it began the chunk from

  test('a chunk another reading kept meanwhile is not folded in twice: this reading stops', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const gates = new ScriptGates();
    const [r0, r1] = replies(t);
    const p = new ScriptedProvider([chunk(r0, 'first'), chunk(r1)], { gates });
    const run = runHidden(store, p, cleared(t), t.id, V, new AbortController().signal);
    await vi.waitFor(() => expect(p.calls).toHaveLength(1));
    const other: Triage = { ...t, hidden: { ...t.hidden, areas: [{ id: 'c0-1', section: ids(t)[0], kind: 'money', quote: TWO_CHUNK.fees, why: 'Kept by the other.' }], chunksRead: 1, chunksTotal: 2 } };
    await store.saveTriage(other);
    gates.open('first');
    await run;
    expect((await saved(t.id)).hidden).toEqual(other.hidden);
    expect(p.calls).toHaveLength(1);
  }); // fails if the runner folds its chunk into a triage that has moved past it

  test('aborted while a chunk is out, it saves nothing of it and makes no further call', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const gates = new ScriptGates();
    const [r0, r1] = replies(t);
    const p = new ScriptedProvider([chunk(r0, 'first'), chunk(r1)], { gates });
    const ctrl = new AbortController();
    const run = runHidden(store, p, cleared(t), t.id, V, ctrl.signal);
    await vi.waitFor(() => expect(p.calls).toHaveLength(1));
    ctrl.abort();
    gates.open('first');
    await run;
    expect(p.calls).toHaveLength(1);
    expect((await saved(t.id)).hidden).toEqual(t.hidden);

    // A reply already on its way when the learner left (a provider that does not hear the abort) is not saved either.
    const g2 = new ScriptGates();
    const deaf = new ScriptedProvider([chunk(r0, 'late'), chunk(r1)], { gates: g2 });
    const unhearing = { ...deaf, id: deaf.id, model: deaf.model, listModels: () => deaf.listModels(), text: deaf.text.bind(deaf),
      structured: <T,>(req: Parameters<typeof deaf.structured<T>>[0]) => deaf.structured<T>({ ...req, signal: undefined }) };
    const c2 = new AbortController();
    const late = runHidden(store, unhearing, cleared(t), t.id, V, c2.signal);
    await vi.waitFor(() => expect(deaf.calls).toHaveLength(1));
    c2.abort();
    g2.open('late');
    await late;
    expect(deaf.calls).toHaveLength(1);
    expect((await saved(t.id)).hidden).toEqual(t.hidden);

    // Aborted before it starts: no call at all.
    const q = new ScriptedProvider([chunk(r0)]);
    await runHidden(store, q, cleared(t), t.id, V, AbortSignal.abort());
    expect(q.calls).toEqual([]);
  }); // fails if the abort is not checked before saving and before each call

  test('parts never combine across chunks: chunk A and chunk B each give one passing part for the same topic; A\'s part is the answer, alone, and B\'s is not kept or joined to it', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const [s1, s2] = ids(t);
    // Each chunk's reply holds one part for `money`, each passing on its own chunk; neither reply gives a second part.
    const a = { areas: [], answers: [{ topic: 'money', section: s1, quote: TWO_CHUNK.fees, says: TWO_CHUNK.fees }] };
    const b = { areas: [], answers: [{ topic: 'money', section: s2, quote: TWO_CHUNK.term, says: TWO_CHUNK.term }] };
    const p = new ScriptedProvider([chunk(a), chunk(b)]);
    expect(await runHidden(store, p, cleared(t), t.id, V, new AbortController().signal)).toBe('ended');
    const after = await saved(t.id);
    const { docText, sections } = after.source as { docText: string; sections: DocSection[] };
    // A part alone is a full answer as the ruling reads it, so A's stands; B's part neither replaces it nor is merged into it.
    expect(after.hidden.answered).toEqual({ money: quoteOf(docText, sections, TWO_CHUNK.fees.replace(/\.$/, '')) });
    expect(JSON.stringify(after.hidden.answered)).not.toContain(TWO_CHUNK.term.replace(/\.$/, '').slice(0, 20));
    expect(after.hidden.chunksRead).toBe(2);
  }); // fails if a later chunk's part replaces the earlier answer or is combined with it into one
});
