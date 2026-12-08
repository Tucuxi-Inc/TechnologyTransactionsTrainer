// The end-to-end triage scripts (e2e/scripts/triage-*.json) are replayed in a real browser, each by a scripted provider that answers a
// call with the first entry of its purpose. These replay each script through the real engine functions the screens call, in the order
// the spec makes its calls, on the spec's own fixture and the spec's own words, so a script the device's checks would refuse fails here,
// saying why, and not as a timeout in a browser (the pattern of src/engine/e2e-scripts.test.ts). What is checked is what the specs rely
// on: each reply kept on the first ask (no re-ask, so the browser makes exactly the calls the spec counts), the coach turning up when the
// spec expects it and no other time, the press due on the one call the spec presses and on no other, and the depth seed read and planned.
import { readFileSync } from 'node:fs';
import { catalogOf } from '@/content/catalog';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { readDocument } from '@/doc/read';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { drawLenses, planOwn } from '@/engine/own/plan';
import { chainFor, readOwn } from '@/engine/own/read';
import type { Confirmed } from '@/engine/own/confirmed';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { testContent } from '@/test-content';
import { coachDue, coachSweep, coachTurn, type CoachMoment } from './coach';
import { resumeCleared, type Cleared } from './consent';
import { depthSeed } from './depth';
import { habitsForIssue } from './habits';
import { readIssuesChunk, silences } from './issues';
import { issueText, pressCall, pressDue } from './press';
import { productPress, productPressDue, readingFromOwn, readQuestion } from './product';
import { inDocument, quoteFromSelection, splitSections, type DocQuote } from './sections';
import { prefillOf, readingOf, readStructure } from './structure';
import { TriageSchema, type Issue, type Triage } from './types';
// The specs' own words and choices, which they import too.
import { WORDS } from '../../../e2e/triage-words';

const scripts = import.meta.glob('../../../e2e/scripts/triage-*.json', { eager: true, import: 'default' }) as Record<string, ScriptEntry[]>;
const script = (name: string): ScriptEntry[] => {
  const s = scripts[`../../../e2e/scripts/${name}.json`];
  if (!s) throw new Error(`no script ${name}`);
  return s;
};
const content = testContent();
const catalog = catalogOf(content);
const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
/** What a spec types as the learner's own text reaches the reading only through the notice; here, as the depth seed's own test does. */
const confirmed = (text: string) => text as Confirmed;

/** A fixture of e2e/fixtures as the start screen reads it: the reader, then the sections. */
async function readFixture(name: string) {
  const b = readFileSync(`e2e/fixtures/${name}`);
  const r = await readDocument({ name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer });
  if (!r.ok) throw new Error(`${name} was refused: ${r.why}`);
  return splitSections(r.lines);
}

const EMPTY = { step: 'read', consent: null, reading: null, context: null, hidden: { areas: [], answered: {}, skipped: [], dismissed: [], chunksRead: 0, chunksTotal: 0 }, issues: [], order: [], turns: [], sweepDone: false, advice: null, calls: {}, startedAt: 1, updatedAt: 1 } as const;

/** A triage as the start screen keeps it, its notice accepted for the scripted provider, and its clearance. */
function started(over: Partial<Triage>, p: ScriptedProvider): { t: Triage; cleared: Cleared } {
  const t = TriageSchema.parse({ ...EMPTY, id: 'tri-e2e', level: 'guided', ...over, consent: { provider: p.id, model: p.model, at: 2 } });
  const cleared = resumeCleared(t, p);
  if (cleared === null) throw new Error('not cleared');
  return { t, cleared };
}

/** A quote of `words` where they stand, as the document view makes one from a selection. */
function quoteOf(t: Triage, words: string): DocQuote {
  if (!('docText' in t.source)) throw new Error('no document');
  const at = t.source.docText.indexOf(words);
  if (at < 0) throw new Error(`not in the document: ${words}`);
  const q = quoteFromSelection(t.source.docText, t.source.sections, at, at + words.length);
  if ('refused' in q) throw new Error(`cannot quote ${words}: ${q.refused}`);
  expect(inDocument(t.source.docText, t.source.sections, q)).toBe(true);
  return q;
}

const blank = (over: Pick<Issue, 'id' | 'title' | 'area'> & Partial<Issue>): Issue => ({
  quote: null, fact: null, gap: null, call: null, reason: '', ask: '', fallback: '', undoable: null, undoReason: '', specialist: null, cost: '',
  habits: [], help: [], press: null, depth: null, revisedAfterDepth: false, ...over,
});

/** The hidden reading of the one chunk, folded in as the screen's runner folds it. */
async function hiddenRead(p: ScriptedProvider, cleared: Cleared, t: Triage): Promise<Triage> {
  const r = await readIssuesChunk(p, cleared, t, 0, V);
  if (!r.ok) throw new Error(`read_issues: ${r.message}`);
  return { ...t, hidden: { ...t.hidden, areas: r.value.areas, answered: r.value.answered, chunksRead: 1, chunksTotal: 1 } };
}

/** Adds an issue as the sweep does, then asks the coach as the sweep does; gives the triage and the question asked, if any. */
async function add(p: ScriptedProvider, cleared: Cleared, t: Triage, issue: Issue): Promise<{ t: Triage; asked: string | null }> {
  const next = { ...t, issues: [...t.issues, issue], order: [...t.order, issue.id] };
  return coach(p, cleared, next, { when: 'added', issueId: issue.id });
}
async function coach(p: ScriptedProvider, cleared: Cleared, t: Triage, m: CoachMoment, help?: 'nudge'): Promise<{ t: Triage; asked: string | null }> {
  const due = coachDue(t, m, help);
  const r = await coachSweep(p, cleared, t, m, V, undefined, help);
  if (r === null) return { t, asked: null };
  if (!r.ok) throw new Error(`coach_sweep: ${r.message}`);
  return { t: { ...t, turns: [...t.turns, coachTurn(r.value, due!, 3, help)] }, asked: r.value };
}

/** The call saved on an issue as the sort saves it: its habits fixed on its first call, from the context as it stands. */
function called(t: Triage, id: string, fields: Partial<Issue>): Triage {
  return {
    ...t,
    issues: t.issues.map((i) => {
      if (i.id !== id) return i;
      const habits = i.habits.length === 0 ? habitsForIssue(catalog, t.context?.poles ?? {}, issueText(i, t)).map((h) => h.habit) : i.habits;
      return { ...i, ...fields, habits };
    }),
  };
}

/** The depth seed read and planned, as the depth step's reading and planning screens do. */
async function depth(p: ScriptedProvider, t: Triage, issueId: string) {
  const text = confirmed(depthSeed(t, issueId));
  const read = await readOwn(p, catalog, text, V);
  if (!read.ok) throw new Error(`read_own: ${read.message}`);
  if (read.value.thin) throw new Error('the seed read as thin');
  const targets = chainFor(read.value, catalog, t.level, []);
  expect(targets.length).toBe(3);
  const loaded = await catalog.load([...targets.map((x) => x.habit), ...(read.value.topic ? [read.value.topic] : [])]);
  const plan = await planOwn(p, loaded, { text, read: read.value, targets, lenses: drawLenses(targets.length), id: 'own-depth-e2e', level: t.level }, V);
  if (!plan.ok) throw new Error(`plan_own: ${plan.message}`);
  return plan.value;
}

const purposes = (p: ScriptedProvider) => p.calls.map((c) => c.purpose);
/** The session's own calls, which the browser makes after the plan: their purposes, in the order the session asks them. */
const SESSION = ['read_answer', 'acknowledge', 'draft_note', 'reflect_narrative', 'variant'];

describe('triage-draft.json, on msa-numbered.pdf at guided', () => {
  test('every call the draft spec makes is kept on the first ask, the coach and the press come where the spec waits for them, and the depth seed is read and planned', async () => {
    const entries = script('triage-draft');
    const p = new ScriptedProvider(entries);
    const doc = await readFixture('msa-numbered.pdf');
    let { t, cleared } = started({ kind: 'draft', title: 'msa-numbered', source: { name: 'msa-numbered.pdf', ...doc } }, p);

    const structure = await readStructure(p, cleared, t, V);
    if (!structure.ok) throw new Error(`read_structure: ${structure.message}`);
    expect(structure.value.docKind).toBe('agreement');
    t = { ...t, reading: readingOf(structure.value), step: 'sweep', context: WORDS.draft.context };

    t = await hiddenRead(p, cleared, t);
    expect(t.hidden.areas.map((a) => a.section)).toEqual(['s13', 's22', 's28']);
    expect(Object.keys(t.hidden.answered)).toHaveLength(8);
    // The silences once the reading is whole: the coach's done turn is about the first of them.
    expect(silences(t).map((x) => x.id)).toEqual(['people', 'disputes', 'compliance']);

    const [a, b, c] = WORDS.draft.issues;
    let asked: string | null;
    ({ t, asked } = await add(p, cleared, t, blank({ id: 'A', title: a.title, area: a.area, quote: quoteOf(t, a.quote) })));
    expect(asked).toBe(WORDS.draft.coachAdded);
    ({ t, asked } = await add(p, cleared, t, blank({ id: 'B', title: b.title, area: b.area, quote: quoteOf(t, b.quote) })));
    expect(asked).toBeNull();
    ({ t, asked } = await add(p, cleared, t, blank({ id: 'C', title: c.title, area: c.area, quote: quoteOf(t, c.quote) })));
    expect(asked).toBeNull();
    t = { ...t, sweepDone: true };
    ({ t, asked } = await coach(p, cleared, t, { when: 'done' }));
    expect(asked).toBe(WORDS.draft.coachDone);
    t = { ...t, step: 'sort' };

    // The cap is traded (pressed); the other two are fought (never pressed at high stakes).
    for (const [id, issue] of [['A', a], ['B', b], ['C', c]] as const) {
      t = called(t, id, { call: issue.call, reason: issue.reason, ask: issue.ask, fallback: issue.fallback });
      const press = await pressCall(p, cleared, t, id, await catalog.load(t.issues.find((i) => i.id === id)!.habits), V);
      if (id === 'A') {
        if (press === null || !press.ok) throw new Error(`press_call: ${press === null ? 'not due' : press.message}`);
        expect(press.value.question).toBe(WORDS.draft.press);
        t = { ...t, issues: t.issues.map((i) => (i.id === id ? { ...i, press: press.value } : i)) };
      } else {
        expect(press).toBeNull();
      }
    }
    expect(t.issues.find((i) => i.id === 'A')!.habits).toEqual(WORDS.draft.habits);
    expect(pressDue(t.issues.find((i) => i.id === 'A')!, t, catalog.depth())).toBe(false);

    t = { ...t, step: 'depth' };
    const planned = await depth(p, t, 'A');
    expect(planned.points.map((x) => x.question)).toEqual(WORDS.draft.depthQuestions);

    // Every call above was answered by its own entry on the first ask, and what is left is the session's, in its order.
    expect(purposes(p)).toEqual(['read_structure', 'read_issues', 'coach_sweep', 'coach_sweep', 'press_call', 'read_own', 'plan_own']);
    expect(entries.slice(p.calls.length).map((e) => e.purpose)).toEqual(SESSION);
  });
});

describe('triage-product.json, on prd-silent.docx at guided', () => {
  test('the document is read as a product document stating only the data it collects; the coach asks about permission to receive texts, then a silence the learner dismisses, then another; the gap draws one goal press', async () => {
    const entries = script('triage-product');
    const p = new ScriptedProvider(entries);
    const doc = await readFixture('prd-silent.docx');
    let { t, cleared } = started({ kind: 'draft', title: 'prd-silent', source: { name: 'prd-silent.docx', ...doc } }, p);

    const structure = await readStructure(p, cleared, t, V);
    if (!structure.ok) throw new Error(`read_structure: ${structure.message}`);
    expect(structure.value.docKind).toBe('product');
    const fromDoc = prefillOf(structure.value, t);
    // The document's own words for how data moves (what it collects); nothing for the rest, which the context marks.
    expect(Object.keys(fromDoc)).toEqual(['dataFlow']);
    expect(fromDoc.dataFlow?.text).toBe(WORDS.product.dataFlow);
    t = { ...t, kind: 'product', reading: readingOf(structure.value), step: 'sweep', context: { ...WORDS.product.context, dataFlow: WORDS.product.dataFlow, fromDoc } };

    t = await hiddenRead(p, cleared, t);
    expect(silences(t)[0]?.id).toBe('data_stored');

    let asked: string | null;
    const passage = WORDS.product.passage;
    ({ t, asked } = await add(p, cleared, t, blank({ id: 'P', title: passage.title, area: passage.area, quote: quoteOf(t, passage.quote) })));
    expect(asked).toBe(WORDS.product.coachTexts);
    expect(t.turns.at(-1)?.target).toBe('silence:messaging_consent');

    const gap = WORDS.product.gap;
    ({ t, asked } = await add(p, cleared, t, blank({ id: 'G', title: gap.topic, area: gap.area, gap: { topic: gap.topic, question: gap.question } })));
    expect(asked).toBeNull();

    t = { ...t, sweepDone: true };
    ({ t, asked } = await coach(p, cleared, t, { when: 'done' }));
    expect(asked).toBe(WORDS.product.coachDismissed);
    expect(t.turns.at(-1)?.target).toBe('silence:data_stored');
    // The learner says the document does address it: kept on the device, and the coach moves on to another.
    t = { ...t, hidden: { ...t.hidden, dismissed: ['data_stored'] } };
    ({ t, asked } = await coach(p, cleared, t, { when: 'done' }, 'nudge'));
    expect(asked).toBe(WORDS.product.coachAfter);
    expect(t.turns.at(-1)?.target).not.toBe('silence:data_stored');

    t = { ...t, step: 'sort' };
    t = called(t, 'G', { ...gap.fields });
    expect(productPressDue(t.issues.find((i) => i.id === 'G')!)).toBe('goal');
    const press = await productPress(p, cleared, t, 'G', V);
    if (press === null || !press.ok) throw new Error(`press_call: ${press === null ? 'not due' : press.message}`);
    expect(press.value.question).toBe(WORDS.product.press);

    expect(purposes(p)).toEqual(['read_structure', 'read_issues', 'coach_sweep', 'coach_sweep', 'coach_sweep', 'press_call']);
    expect(entries).toHaveLength(p.calls.length);
  });
});

describe('triage-question.json, a typed question at guided', () => {
  test('the question is read fact by fact; the coach comes on the issue and at done; the one-way door after launch is pressed', async () => {
    const entries = script('triage-question');
    const p = new ScriptedProvider(entries);
    let { t, cleared } = started({ kind: 'question', title: 'q', source: { question: WORDS.question.text } }, p);

    const read = await readQuestion(p, cleared, t, catalog, confirmed(WORDS.question.text), V);
    if (!read.ok) throw new Error(`read_own: ${'message' in read ? read.message : read.reason}`);
    if (read.value.thin) throw new Error('the question read as thin');
    const reading = readingFromOwn(read.value);
    expect(reading.facts).toEqual(WORDS.question.facts);
    t = { ...t, reading, step: 'sweep', context: WORDS.question.context };

    t = await hiddenRead(p, cleared, t);
    let asked: string | null;
    const one = WORDS.question.issue;
    ({ t, asked } = await add(p, cleared, t, blank({ id: 'Q', title: one.title, area: one.area, fact: one.fact })));
    expect(asked).toBe(WORDS.question.coachAdded);
    t = { ...t, sweepDone: true };
    ({ t, asked } = await coach(p, cleared, t, { when: 'done' }));
    expect(asked).toBe(WORDS.question.coachDone);

    t = { ...t, step: 'sort' };
    t = called(t, 'Q', { ...one.fields });
    expect(productPressDue(t.issues[0])).toBe('one_way');
    const press = await productPress(p, cleared, t, 'Q', V);
    if (press === null || !press.ok) throw new Error(`press_call: ${press === null ? 'not due' : press.message}`);
    expect(press.value.question).toBe(WORDS.question.press);

    expect(purposes(p)).toEqual(['read_own', 'read_issues', 'coach_sweep', 'coach_sweep', 'press_call']);
    expect(entries).toHaveLength(p.calls.length);
  });
});
