// Coaching the sweep (draft triage, Task 9; spec §6.4, §6.10): from the mentor's hidden reading and the document's silences, by the
// learner's level, always as a question and never as a finding. Every provider here is scripted.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { readDocument } from '@/doc/read';
import type { DocLine } from '@/doc/types';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider, ReAskReason } from '@/provider/types';
import {
  coachDue, coachFindings, coachSchema, coachSweep, coachTurn, GUIDED_COACH_MAX, recordSweepHelp, uncovered, unheard, type CoachTarget,
} from './coach';
import { NoticeNeeded } from './consent';
import { silences } from './issues';
import { chunkSections, splitSections, type DocSection } from './sections';
import { DRAFT_TOPICS, PRODUCT_TOPICS, TOPIC_GLOSSES, TOPIC_PHRASES, topicsFor, type Topic } from './topics';
import { anIssue, asCleared, DOC_SECTIONS, DOC_TEXT, PRODUCT_TRIAGE, quoteOf, TRIAGE } from './triage-test-kit';
import { TriageSchema, type HiddenArea, type Issue, type ProductContext, type Triage } from './types';

const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const cleared = (t: Pick<Triage, 'id'>) => asCleared({ triageId: t.id, provider: 'scripted', model: 'scripted' });
const script = (...questions: unknown[]): ScriptEntry[] => questions.map((q) => ({ purpose: 'coach_sweep', reply: typeof q === 'string' ? { question: q } : q }));
/** A scripted provider that keeps every re-ask's word. */
type Recording = ScriptedProvider & Pick<Provider, 'onReask'> & { reasons: ReAskReason[] };
function provider(...questions: unknown[]): Recording {
  const p = new ScriptedProvider(script(...questions)) as Recording;
  p.reasons = [];
  p.onReask = (why) => p.reasons.push(why);
  return p;
}
const docOf = (t: Triage) => t.source as { docText: string; sections: DocSection[] };
const line = (text: string): DocLine => ({ text, page: null, number: null, heading: false });

const FEES = 'Customer will pay the fees in each order form within thirty days of invoice.';
const CAP = 'capped at the fees paid in the twelve months before the claim';
const TERMINATE = 'Either party may terminate this Agreement on ninety days written notice.';
const [, S2, S3, S4] = DOC_SECTIONS.map((s) => s.id); // 1. Services, 2. Fees, 9. Limitation of Liability, 12. Term and Termination

const hiddenArea = (id: string, section: string, kind: string, quote: string): HiddenArea => ({ id, section, kind, quote, why: 'It decides what one side can lose.' });
const FEES_AREA = hiddenArea('c0-1', S2, 'money', FEES);
const CAP_AREA = hiddenArea('c0-2', S3, 'liability', CAP);
const TERM_AREA = hiddenArea('c0-3', S4, 'term_and_exit', TERMINATE);
const onCap = anIssue({ id: 'i-cap', title: 'The cap on liability', area: 'liability', quote: quoteOf(DOC_TEXT, DOC_SECTIONS, CAP) });
const onTerm = anIssue({ id: 'i-term', title: 'Ending on notice', area: 'term_and_exit', quote: quoteOf(DOC_TEXT, DOC_SECTIONS, TERMINATE) });

/**
 * The kit's draft in its sweep at a level: the reading complete and every agreement area answered (so there is no silence), the given
 * hidden areas and issues, and no coach turn yet.
 */
function draftSweep(level: Triage['level'], areas: HiddenArea[], issues: Issue[]): Triage {
  const answered = Object.fromEntries(DRAFT_TOPICS.map((x) => [x.id, quoteOf(DOC_TEXT, DOC_SECTIONS, TERMINATE)]));
  return {
    ...TRIAGE, level, step: 'sweep', sweepDone: false, issues, order: issues.map((i) => i.id), turns: [],
    hidden: { areas, answered, skipped: [], dismissed: [], chunksRead: 1, chunksTotal: 1 },
  };
}

/**
 * The kit's product triage (consumer, general sector) built on prd-silent.docx (ruling R10: the kit's own product document answers
 * data_shared): order-status texts whose Experience section sends texts and never mentions permission. The reading is complete and
 * answered nothing, there are no issues, and no coach turn yet.
 */
async function prdSilent(level: Triage['level']): Promise<Triage> {
  const b = readFileSync('src/doc/fixtures/prd-silent.docx');
  const r = await readDocument({ name: 'prd-silent.docx', bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer });
  if (!r.ok) throw new Error(`prd-silent.docx did not read: ${r.why}`);
  const { docText, sections } = splitSections(r.lines);
  const total = chunkSections(sections).length;
  return {
    ...PRODUCT_TRIAGE, id: 'tri-prd-silent', level, step: 'sweep', sweepDone: false, source: { name: 'prd-silent.docx', docText, sections },
    issues: [], order: [], turns: [], hidden: { areas: [], answered: {}, skipped: [], dismissed: [], chunksRead: total, chunksTotal: total },
  };
}
const sectionNamed = (t: Triage, heading: string) => docOf(t).sections.find((s) => s.heading === heading)!;
const SENDS = "the app sends a text to the phone number on the shopper's account";
const COLLECTS = "The feature collects the shopper's phone number";
const withIssues = (t: Triage, issues: Issue[]): Triage => ({ ...t, issues, order: issues.map((i) => i.id) });
const passage = (t: Triage, id: string, area: string, words: string): Issue =>
  anIssue({ id, title: 'Texts at each step', area, quote: quoteOf(docOf(t).docText, docOf(t).sections, words) });
const gap = (id: string, area: string, topic: string): Issue => anIssue({ id, title: topic, area, gap: { topic, question: 'What will the team do about this?' } });
const topicOf = (t: Triage, id: string): Topic => topicsFor(t).find((x) => x.id === id)!;
const silenceId = (target: CoachTarget | undefined) => (target !== undefined && 'silence' in target ? target.silence.id : null);
const areaId = (target: CoachTarget | undefined) => (target !== undefined && 'area' in target ? target.area.id : null);

describe('silences in the sweep', () => {
  test('guided names a silence as a question to put to the team', async () => {
    const base = await prdSilent('guided');
    const t = withIssues(base, [passage(base, 'x1', 'consumer', SENDS)]);
    const due = coachDue(t, { when: 'added', issueId: 'x1' });
    expect(due).toEqual({ target: { silence: topicOf(t, 'messaging_consent') }, strength: 'name' });
    // The coach follows where the learner is working: an issue filed under another area raises that area's first silence instead.
    const security = withIssues(base, [passage(base, 'x2', 'security', SENDS)]);
    expect(silenceId(coachDue(security, { when: 'added', issueId: 'x2' })?.target)).toBe('data_stored');
    // An area with no silence left raises nothing at that moment.
    const content = withIssues(base, [passage(base, 'x3', 'content', SENDS)]);
    expect(coachDue({ ...content, context: { ...(content.context as ProductContext), audience: 'business' } }, { when: 'added', issueId: 'x3' })).toBeNull();

    const p = provider('Before the first text goes out, what would you ask the team about permission from shoppers to receive texts?');
    const r = await coachSweep(p, cleared(t), t, { when: 'added', issueId: 'x1' }, V);
    expect(r).toEqual({ ok: true, value: 'Before the first text goes out, what would you ask the team about permission from shoppers to receive texts?' });
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].purpose).toBe('coach_sweep');
    // At 'name' the prompt gives the topic by its phrase (TOPIC_PHRASES), for a question to put to the team.
    expect(`${p.calls[0].system}\n${p.calls[0].user}`).toContain(TOPIC_PHRASES.messaging_consent);
    expect(`${p.calls[0].system}\n${p.calls[0].user}`).toMatch(/team/);
  }); // fails if a guided 'added' silence is not keyed on the newest issue's area, or is not the first unheard one in list order

  test('at done the first unheard silence in list order comes before an uncovered area', async () => {
    const base = await prdSilent('supported');
    const data = sectionNamed(base, 'Data');
    const t = { ...base, hidden: { ...base.hidden, areas: [hiddenArea('c0-1', data.id, 'privacy', COLLECTS)] } };
    expect(uncovered(t).map((a) => a.id)).toEqual(['c0-1']);
    // The product lens keys an area on its domain: a privacy issue anywhere covers it, an issue in its own section under another does not.
    expect(uncovered(withIssues(t, [passage(t, 'x1', 'privacy', SENDS)]))).toEqual([]);
    expect(uncovered(withIssues(t, [passage(t, 'x2', 'security', COLLECTS)])).map((a) => a.id)).toEqual(['c0-1']);
    // A draft keys it on its section: an issue in the section under any area covers it, one elsewhere under its area does not.
    const d = draftSweep('supported', [TERM_AREA], []);
    expect(uncovered(withIssues(d, [{ ...onTerm, area: 'other' }]))).toEqual([]);
    expect(uncovered(withIssues(d, [{ ...onCap, area: 'term_and_exit' }])).map((a) => a.id)).toEqual(['c0-3']);
    const due = coachDue(t, { when: 'done' });
    expect(due).toEqual({ target: { silence: unheard(t)[0] }, strength: 'kind' });
    expect(unheard(t)[0].id).toBe('data_collected');
    // A draft's uncovered area comes first; its silences after.
    const draft = { ...draftSweep('supported', [TERM_AREA], []), hidden: { ...draftSweep('supported', [TERM_AREA], []).hidden, answered: {} } };
    expect(areaId(coachDue(draft, { when: 'done' })?.target)).toBe('c0-3');
    expect(silenceId(coachDue({ ...draft, hidden: { ...draft.hidden, areas: [] } }, { when: 'done' })?.target)).toBe('scope');
  }); // fails if the product lens's 'done' takes an uncovered area before its silences, or the silences out of list order

  test('a dismissed silence is never coached', async () => {
    const base = await prdSilent('independent');
    const first = unheard(base)[0].id;
    const once = { ...base, hidden: { ...base.hidden, dismissed: [first] } };
    expect(unheard(once).map((x) => x.id)).not.toContain(first);
    expect(silenceId(coachDue(once, { when: 'done' })?.target)).toBe(unheard(once)[0].id);
    // A silence already coached is not coached again, at done or as the learner goes.
    const asked = { ...base, level: 'supported' as const, turns: [coachTurn('What would you ask the team about privacy?', { target: { silence: unheard(base)[0] }, strength: 'kind' }, 1)] };
    expect(silenceId(coachDue(asked, { when: 'done' })?.target)).toBe(unheard(base)[1].id);
    // Every silence dismissed: nothing is due, not even at done.
    const all = { ...base, hidden: { ...base.hidden, dismissed: silences(base).map((x) => x.id) } };
    expect(unheard(all)).toEqual([]);
    expect(coachDue(all, { when: 'done' })).toBeNull();
    const guided = withIssues({ ...all, level: 'guided' }, [passage(all, 'x1', 'consumer', SENDS)]);
    expect(coachDue(guided, { when: 'added', issueId: 'x1' })).toBeNull();
  }); // fails if unheard ignores hidden.dismissed

  test("a silence question at 'kind' or 'ask' names its area and not the question", async () => {
    const t = await prdSilent('supported');
    const target: CoachTarget = { silence: topicOf(t, 'messaging_consent') };
    const good = 'What would you want to ask the team about the consumer side of how this feature reaches shoppers?';
    const names = 'Has the team got permission to send texts, calls or marketing email to shoppers?';
    for (const strength of ['kind', 'ask'] as const) {
      expect(coachFindings(good, target, strength, t, V)).toEqual([]);
      expect(coachFindings(names, target, strength, t, V).length).toBeGreaterThan(0);
    }
    // At 'name' the question itself may be named.
    expect(coachFindings(names, target, 'name', t, V)).toEqual([]);

    const p = provider(names, good);
    const r = await coachSweep(p, cleared(t), { ...t, issues: [] }, { when: 'done' }, V);
    // At done the first unheard silence is data_collected, so its gloss is the one the question must not repeat.
    expect(r).toEqual({ ok: true, value: names });
    const collected = 'Do you know what data it collects from each shopper?';
    const q = provider(collected, good);
    const r2 = await coachSweep(q, cleared(t), t, { when: 'done' }, V);
    expect(r2).toEqual({ ok: true, value: good });
    expect(q.reasons).toEqual(['names a section']);
    // The prompt names the area, and not the topic's gloss.
    expect(q.calls[0].user + q.calls[0].system).toContain('privacy');
    expect(q.calls[0].user + q.calls[0].system).not.toContain(TOPIC_PHRASES.data_collected);
  }); // fails if the 'kind'/'ask' guard on the topic's label and gloss is dropped, or the gloss is sent at those strengths

  test('a silence question that says the plan fails or violates anything is asked again with \'states a finding\'', async () => {
    const t = await prdSilent('supported');
    const target: CoachTarget = { silence: topicOf(t, 'data_collected') };
    for (const bad of [
      'The plan fails to say what it keeps; what would you ask the team about privacy?',
      'Since the plan lacks a privacy section, what would you ask the team?',
      'Does this violate privacy rules, and what would you ask the team?',
      'Is this non-compliant, and what would you ask the team about privacy?',
      'Could this be unlawful, and what would you ask the team about privacy?',
    ]) {
      const f = coachFindings(bad, target, 'kind', t, V);
      expect(f.length, bad).toBeGreaterThan(0);
    }
    const p = provider('The plan fails on privacy; what would you ask the team about it?', 'What would you want to ask the team about privacy here?');
    const r = await coachSweep(p, cleared(t), t, { when: 'done' }, V);
    expect(r).toEqual({ ok: true, value: 'What would you want to ask the team about privacy here?' });
    expect(p.reasons).toEqual(['states a finding']);
  }); // fails if the finding-word guard on a silence's question is dropped

  test('a gap filed under privacy covers the privacy silences and a passage issue does not', async () => {
    const t = await prdSilent('supported');
    const privacy = (xs: Topic[]) => xs.filter((x) => x.area === 'privacy').map((x) => x.id);
    expect(privacy(unheard(t)).length).toBeGreaterThan(0);
    const withPassage = withIssues(t, [passage(t, 'x1', 'privacy', COLLECTS)]);
    expect(privacy(unheard(withPassage))).toEqual(privacy(unheard(t)));
    const withGap = withIssues(t, [gap('g1', 'privacy', 'What happens to the phone numbers')]);
    expect(privacy(unheard(withGap))).toEqual([]);
    // Only privacy's: every other area's silences are still unheard.
    expect(unheard(withGap)).toEqual(unheard(t).filter((x) => x.area !== 'privacy'));
  }); // fails if a passage issue covers a silence, or a gap covers silences outside its own area

  test('a silence is never coached while the reading is incomplete', async () => {
    const t = await prdSilent('supported');
    const partial = { ...t, hidden: { ...t.hidden, chunksRead: 0 } };
    expect(unheard(partial)).toEqual([]);
    expect(coachDue(partial, { when: 'done' })).toBeNull();
    const skipped = { ...t, hidden: { ...t.hidden, skipped: [0] } };
    expect(coachDue(skipped, { when: 'done' })).toBeNull();
    // The areas of a partial reading still coach.
    const data = sectionNamed(t, 'Data');
    const withArea = { ...partial, hidden: { ...partial.hidden, areas: [hiddenArea('c0-1', data.id, 'privacy', COLLECTS)] } };
    expect(areaId(coachDue(withArea, { when: 'done' })?.target)).toBe('c0-1');
    const p = provider('What would you ask the team?');
    expect(await coachSweep(p, cleared(partial), partial, { when: 'done' }, V)).toBeNull();
    expect(p.calls).toHaveLength(0);
  }); // fails if unheard reads silences of a partial reading (it must go through silences(t))
});

describe('areas in the sweep, by level', () => {
  test('guided names a skipped earlier area after an issue is added', async () => {
    const t = draftSweep('guided', [CAP_AREA, FEES_AREA, TERM_AREA], [onCap, onTerm]);
    expect(uncovered(t).map((a) => a.id)).toEqual(['c0-1']); // fees: no issue in section 2
    // In the document's order, whatever order the reading noted them in.
    expect(uncovered(draftSweep('guided', [TERM_AREA, CAP_AREA, FEES_AREA], [])).map((a) => a.id)).toEqual(['c0-1', 'c0-2', 'c0-3']);
    // The learner adds an issue in section 12, past the fees they skipped: the coach names it.
    expect(coachDue(t, { when: 'added', issueId: 'i-term' })).toEqual({ target: { area: FEES_AREA }, strength: 'name' });
    // An issue in section 1 has nothing uncovered before it.
    const early = draftSweep('guided', [CAP_AREA, FEES_AREA, TERM_AREA], [onCap, onTerm, anIssue({ id: 'i-svc', title: 'Services', area: 'other', quote: quoteOf(DOC_TEXT, DOC_SECTIONS, 'will provide the analytics services') })]);
    expect(coachDue(early, { when: 'added', issueId: 'i-svc' })).toBeNull();

    const p = provider('Before the cap and the exit, what did you make of what Section 2 says about when fees fall due?');
    const r = await coachSweep(p, cleared(t), t, { when: 'added', issueId: 'i-term' }, V);
    expect(r).toEqual({ ok: true, value: 'Before the cap and the exit, what did you make of what Section 2 says about when fees fall due?' });
    expect(p.calls[0].user).toContain(DOC_SECTIONS[1].text.trim().split('\n').pop()!); // the passage's own section is sent at 'name'
  }); // fails if guided does not name an area before the newest issue's section, or names one after it

  test('supported says nothing until done, then nudges toward a kind without naming the section', async () => {
    const t = draftSweep('supported', [CAP_AREA, TERM_AREA], [onCap]);
    expect(coachDue(t, { when: 'added', issueId: 'i-cap' })).toBeNull();
    // Not even when the learner has skipped an earlier area, as guided would name, or the issue's area has a silence.
    const skipped = draftSweep('supported', [FEES_AREA, TERM_AREA], [onTerm]);
    expect(coachDue(skipped, { when: 'added', issueId: 'i-term' })).toBeNull();
    const silent = { ...skipped, hidden: { ...skipped.hidden, areas: [], answered: {} } };
    expect(coachDue(silent, { when: 'added', issueId: 'i-term' })).toBeNull();
    expect(coachDue({ ...silent, level: 'guided' }, { when: 'added', issueId: 'i-term' })).not.toBeNull();
    const none = provider('What else?');
    expect(await coachSweep(none, cleared(t), t, { when: 'added', issueId: 'i-cap' }, V)).toBeNull();
    expect(none.calls).toHaveLength(0);

    const done = { ...t, sweepDone: true };
    expect(coachDue(done, { when: 'done' })).toEqual({ target: { area: TERM_AREA }, strength: 'kind' });
    const p = provider(
      'What about Section 12 and how the deal ends?',
      'Either party may terminate on ninety days written notice, so what does that leave you with?',
      'Have you looked at how, and how soon, either side can walk away from this deal?',
    );
    const r = await coachSweep(p, cleared(done), done, { when: 'done' }, V);
    expect(r).toEqual({ ok: true, value: 'Have you looked at how, and how soon, either side can walk away from this deal?' });
    expect(p.reasons).toEqual(['names a section', 'names a section']);
    // The area's own number on its own, and a section the passage itself cites, are names too.
    const names = (q: string, tt: Triage, a: HiddenArea) => coachFindings(q, { area: a }, 'kind', tt, V).map((f) => f.problem);
    const NAMES = '"question": names the section or repeats its words';
    expect(names('What does 12 let either side do here?', done, TERM_AREA)).toEqual([NAMES]);
    const cited = splitSections([line('12. Term'), line('Subject to Section 9, either party may end this agreement on notice.')]);
    const ct: Triage = { ...done, source: { name: 'cited.docx', docText: cited.docText, sections: cited.sections } };
    const citedArea = hiddenArea('c0-9', cited.sections[0].id, 'term_and_exit', 'either party may end this agreement on notice');
    expect(names('What does Section 9 let either side do here?', ct, citedArea)).toEqual([NAMES]);
    expect(names('How, and how soon, can either side walk away?', ct, citedArea)).toEqual([]);
    // The prompt carries the kind, not the passage's words.
    expect(p.calls[0].user).toContain('term_and_exit');
    expect(p.calls[0].user).not.toContain(TERMINATE);
  }); // fails if supported is treated as guided (a call on 'added'), or the 'kind' guard on section numbers and quote runs is dropped

  test('independent asks exactly one question after done, and none during', () => {
    const t = draftSweep('independent', [FEES_AREA, TERM_AREA], [onCap]);
    expect(coachDue(t, { when: 'added', issueId: 'i-cap' })).toBeNull();
    const due = coachDue(t, { when: 'done' });
    expect(due).toEqual({ target: { area: FEES_AREA }, strength: 'ask' });
    const after = { ...t, turns: [coachTurn('What might your list have left out?', due!, 5_000)] };
    expect(coachDue(after, { when: 'done' })).toBeNull(); // one per sweep, though the term area is still uncovered
    expect(uncovered(after).map((a) => a.id)).toContain('c0-3');
  }); // fails if independent coaches on 'added', or more than once a sweep

  test('nothing uncovered means no call', async () => {
    for (const level of ['guided', 'supported', 'independent'] as const) {
      const t = draftSweep(level, [CAP_AREA, TERM_AREA], [onCap, onTerm]);
      expect(uncovered(t)).toEqual([]);
      expect(coachDue(t, { when: 'done' })).toBeNull();
      expect(coachDue(t, { when: 'added', issueId: 'i-term' })).toBeNull();
      const p = provider('What else?');
      expect(await coachSweep(p, cleared(t), t, { when: 'done' }, V)).toBeNull();
      expect(p.calls).toHaveLength(0);
    }
  }); // fails if coachDue returns a target when every area is covered and nothing is unheard

  test('a coach question that says "wrong" is asked again', async () => {
    const t = { ...draftSweep('supported', [TERM_AREA], [onCap]), sweepDone: true };
    const p = provider('Is anything wrong with how this deal can end?', 'Have you looked at how, and how soon, either side can walk away?');
    const r = await coachSweep(p, cleared(t), t, { when: 'done' }, V);
    expect(r).toEqual({ ok: true, value: 'Have you looked at how, and how soon, either side can walk away?' });
    expect(p.reasons).toEqual(['wrong word']);
    const target: CoachTarget = { area: TERM_AREA };
    expect(coachFindings("You're right to look at the cap; what about how the deal ends?", target, 'kind', t, V).length).toBeGreaterThan(0);
    expect(coachFindings('Your list reads as Competent; what about how the deal ends?', target, 'kind', t, V).length).toBeGreaterThan(0);
    expect(coachFindings('Would Globex Corp accept how this deal ends?', target, 'kind', t, V).length).toBeGreaterThan(0);
    expect(coachFindings('How does the deal end? And who decides?', target, 'kind', t, V).length).toBeGreaterThan(0);
    expect(coachFindings('Think about how the deal ends.', target, 'kind', t, V).length).toBeGreaterThan(0);
    expect(coachFindings('How does the deal end? Think about it.', target, 'kind', t, V).length).toBeGreaterThan(0);
    // The words of the learner's own issue titles, and the section's own figures, are not brought in.
    expect(coachFindings('Beyond the cap on liability, what about ninety days of notice?', { area: TERM_AREA }, 'name', t, V)).toEqual([]);
  }); // fails if SAYS_WRONG, the verdict, rung, brought-in or one-question guard is dropped

  test('guided stops at five coach turns', () => {
    const areas = [FEES_AREA, TERM_AREA];
    const t = draftSweep('guided', areas, [onCap]);
    const turn = (n: number) => ({ at: n, text: `Question ${n}?`, kind: 'coach' as const, target: `area:other-${n}` });
    const four = { ...t, turns: [1, 2, 3, 4].map(turn) };
    expect(GUIDED_COACH_MAX).toBe(5);
    expect(areaId(coachDue(four, { when: 'done' })?.target)).toBe('c0-1');
    const five = { ...t, turns: [1, 2, 3, 4, 5].map(turn) };
    expect(coachDue(five, { when: 'done' })).toBeNull();
    // Never twice on one area: the fees, once coached, give way to the next.
    const coached = { ...t, turns: [coachTurn('What did you make of the fees?', { target: { area: FEES_AREA }, strength: 'name' }, 1)] };
    expect(areaId(coachDue(coached, { when: 'done' })?.target)).toBe('c0-3');
    // A press is not a coach turn.
    const pressed = { ...t, turns: [1, 2, 3, 4, 5].map((n) => ({ ...turn(n), kind: 'press' as const })) };
    expect(areaId(coachDue(pressed, { when: 'done' })?.target)).toBe('c0-1');
  }); // fails if the guided cap is removed or the coached-target rule is dropped
});

describe('the coach call and the help buttons', () => {
  test('coachSchema caps the question at 300 characters, and nothing is sent without the notice', async () => {
    expect(coachSchema.safeParse({ question: `${'a'.repeat(299)}?` }).success).toBe(true);
    expect(coachSchema.safeParse({ question: `${'a'.repeat(300)}?` }).success).toBe(false);
    const t = { ...draftSweep('supported', [TERM_AREA], [onCap]), sweepDone: true };
    const p = provider('Have you looked at how either side can walk away?');
    const other = asCleared({ triageId: t.id, provider: 'scripted', model: 'another-model' });
    await expect(coachSweep(p, other, t, { when: 'done' }, V)).rejects.toThrow(NoticeNeeded);
    expect(p.calls).toHaveLength(0);
  }); // fails if the cap is lifted or assertCleared is not the first statement

  test('a help button raises the strength by one step, with no call of its own, and is recorded on the turn and the record', () => {
    const t = draftSweep('independent', [FEES_AREA], [onCap]);
    // Independent says nothing as they go; a help button is the learner asking, so a coach is due at the button's strength.
    expect(coachDue(t, { when: 'added', issueId: 'i-cap' })).toBeNull();
    expect(coachDue(t, { when: 'added', issueId: 'i-cap' }, 'nudge')).toEqual({ target: { area: FEES_AREA }, strength: 'kind' });
    expect(coachDue(t, { when: 'added', issueId: 'i-cap' }, 'smaller')).toEqual({ target: { area: FEES_AREA }, strength: 'name', withoutQuote: true });
    expect(coachDue(t, { when: 'added', issueId: 'i-cap' }, 'show')).toEqual({ target: { area: FEES_AREA }, strength: 'name' });
    // A guided learner is already at 'name': Nudge me does not lower it.
    expect(coachDue({ ...t, level: 'guided' }, { when: 'done' }, 'nudge')?.strength).toBe('name');
    // Make it smaller names the area without its quote.
    const target: CoachTarget = { area: FEES_AREA };
    expect(coachFindings('In Section 2, what about "pay the fees in each order form"?', target, 'name', t, V)).toEqual([]);
    expect(coachFindings('In Section 2, what about "pay the fees in each order form"?', target, 'name', t, V, { withoutQuote: true }).length).toBeGreaterThan(0);

    const due = coachDue(t, { when: 'done' }, 'nudge')!;
    const recorded = recordSweepHelp({ ...t, turns: [coachTurn('What about when money changes hands?', due, 6_000, 'nudge')] }, 'nudge');
    expect(recorded.turns).toEqual([{ at: 6_000, text: 'What about when money changes hands?', kind: 'coach', target: 'area:c0-1', help: 'nudge' }]);
    expect(recorded.sweepHelp).toEqual(['nudge']);
    expect(recordSweepHelp(recorded, 'show').sweepHelp).toEqual(['nudge', 'show']);
    expect(TriageSchema.safeParse(recorded).error).toBeUndefined();
    expect(TriageSchema.safeParse({ ...recorded, turns: [{ ...recorded.turns[0], extra: 1 }] }).success).toBe(false);
    // A help-raised turn is the learner's ask: it does not use up the independent learner's one question.
    expect(coachDue({ ...recorded, hidden: { ...recorded.hidden, areas: [FEES_AREA, TERM_AREA] } }, { when: 'done' })?.target).toEqual({ area: TERM_AREA });
  }); // fails if a help button does not raise the strength, or its turn is counted against the level's own coaching

  test('Make it smaller asks for the passage by its section and refuses its words; the button itself makes no call', async () => {
    const t = draftSweep('independent', [FEES_AREA], [onCap]);
    const p = provider('In Section 2, what do you make of "pay the fees in each order form"?', 'In Section 2, what do you make of when the money falls due?');
    // Pressing the button is recorded with no call; the coach it asks for is the one call.
    const pressed = recordSweepHelp(t, 'smaller');
    expect(p.calls).toHaveLength(0);
    const r = await coachSweep(p, cleared(pressed), pressed, { when: 'added', issueId: 'i-cap' }, V, undefined, 'smaller');
    expect(r).toEqual({ ok: true, value: 'In Section 2, what do you make of when the money falls due?' });
    expect(p.reasons).toEqual(['names a section']);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[0].system).toMatch(/without quoting/);
  }); // fails if coachSweep drops withoutQuote, or does not pass the help on to coachDue
});

describe('the coach keeps its own words for a topic (the silences fix)', () => {
  test("the coach names and checks a topic by its phrase, as before the glosses became questions, and never sends a question-form gloss", async () => {
    const t = await prdSilent('supported');
    const target: CoachTarget = { silence: topicOf(t, 'data_shared') };
    const good = 'What would you want to ask the team about the privacy side of this feature?';
    const sharesQuestionOnly = 'Who is the feature built to serve, and who else might touch its records?'; // "who is the", a run of the question alone
    const byPhrase = 'Do you know who data is given to after an order?'; // a run of the phrase, "who data is given or sold to"
    for (const strength of ['kind', 'ask'] as const) {
      expect(coachFindings(good, target, strength, t, V)).toEqual([]);
      expect(coachFindings(sharesQuestionOnly, target, strength, t, V)).toEqual([]);
      expect(coachFindings(byPhrase, target, strength, t, V).map((f) => f.problem)).toEqual(['"question": names the topic it should only point toward']);
    }
    // At 'name' the prompt gives the topic's phrase, and never the hidden reading's question.
    const base = withIssues(t, [passage(t, 'x1', 'consumer', SENDS)]);
    const p = provider('What would you ask the team about permission from shoppers to receive texts?');
    await coachSweep(p, cleared(base), { ...base, level: 'guided' }, { when: 'added', issueId: 'x1' }, V);
    const sent = `${p.calls[0].system}\n${p.calls[0].user}`;
    expect(sent).toContain(`TOPIC: ${TOPIC_PHRASES.messaging_consent}`);
    for (const x of PRODUCT_TOPICS) expect(sent).not.toContain(TOPIC_GLOSSES[x.id]);
  }); // fails if the coach checks or sends the question-form gloss instead of the phrase, or drops the phrase from its check
});
