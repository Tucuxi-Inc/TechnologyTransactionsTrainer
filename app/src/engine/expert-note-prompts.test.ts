// Task 67. The lead's own notes on a statement are shown to the learner at Reflect and are never put into anything a model is
// sent. Every kind of call the app makes for a session whose "do less" point uses a statement that carries notes is made here,
// on a scripted provider that records what each was sent: the fit, the situation, each point (the "do less" one among them), a
// shortening, a question of the learner's own in Frame, the reading of an answer, the acknowledgement, a worded follow-up, the
// note on the draft, the narrative and the changed fact. No note's words are in any of them. Test content and made-up notes only.
// Not made here, because none of them can be about such a session: the provider's own model check (it sends no content), and an
// own scenario's two calls (an own scenario never has a "do less" point).
import { describe, expect, test } from 'vitest';
import { rawTestContent, testDepth } from '@/test-content';
import { loadContent } from '@/content/load';
import type { DepthProse, DepthProseByHabit } from '@/content/depth';
import type { Context } from '@/content/context-poles';
import type { PointDepth, Scenario } from '@/content/schema';
import { generateScenario } from '@/engine/generate';
import type { SituationReply, WrittenPoint } from '@/engine/generate';
import type { GeneratePlan, Target } from '@/engine/picker';
import { askOwnQuestion, startSession, toAnalyse, uncountedNotices } from '@/engine/session';
import { nextPoint, openPoint, skipPoint, submitAnswer } from '@/engine/analyse';
import { submitDraft, toReflect } from '@/engine/advise';
import { tellSession } from '@/engine/readback';
import { answerVariant, expertNotes } from '@/engine/reflect';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry, ScriptedCall } from '@/provider/scripted';
import type { Purpose } from '@/provider/types';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import fixturePoints from '@/engine/fixtures/generated-points.guided.json';
import situationReply from '@/engine/fixtures/generated-situation.guided.json';
import { inWritingOrder } from '@/engine/fixtures/writing-order';

const clone = <T,>(x: T): T => structuredClone(x);

/** Made-up notes, each with a mark of its own that no other text of the test content holds. */
const NOTES = ['Zq made-up note xqvnoteone: the orchard weighs the season before the form.', 'Zq made-up note xqvnotetwo, its second paragraph.'];
const MARKS = ['xqvnoteone', 'xqvnotetwo'];

/** The frozen test content, its words given the made-up notes on every depth statement. */
function notedContent() {
  const { index, prose } = testDepth();
  const noted: DepthProseByHabit = Object.fromEntries(
    Object.entries(prose).map(([habit, words]) => [habit, Object.fromEntries(Object.entries(words).map(([id, w]): [string, DepthProse] => [id, { ...w, expertNote: [...NOTES] }]))]),
  );
  return loadContent(rawTestContent(), { depth: index, depthProse: noted });
}
const content = notedContent();

const base = situationPin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const ORCHARD = 'zq42orchard';
const concede: NonNullable<Target['depth']> = { level: 'concede' as PointDepth['level'], statement: ORCHARD, tags: [], call: 'expert', detail: 'expert', placed: false };
/** The guided plan with its second point a "do less" point on the made-up statement that carries the notes. */
const lessPlan: GeneratePlan = { ...base, level: 'guided', context: CONTEXT, targets: base.targets.map((t, i) => (i === 1 ? { ...t, depth: concede } : { ...t })) };
const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";
const LESS = 1;
/** The fixture's own id: the colleague's name the fixture situation uses follows from it. */
const ID = 'g-157';

/** The script of a whole writing: the fit, the situation, then each point; the "do less" point's replies are `less`. */
function writing(less: (x: WrittenPoint) => ScriptEntry[]): ScriptEntry[] {
  const points = clone(fixturePoints as unknown as WrittenPoint[]);
  return [
    { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } },
    { purpose: 'generate_scenario', reply: situationReply as unknown as SituationReply },
    ...inWritingOrder(lessPlan, points.map((x, i): ScriptEntry[] => (i === LESS ? less({ ...x, reveal: REASON_HERE }) : [{ purpose: 'generate_point', reply: x }]))).flat(),
  ];
}

/** Every text a call was sent, whole. */
const sent = (calls: readonly ScriptedCall[]) => calls.map((c) => `${c.system}\n${c.user}`);

describe("the lead's notes on a statement are never sent to a model (Task 67)", () => {
  test('the content in use holds the notes on the "do less" statement, so the calls below could have been told them', () => {
    expect(content.depthProse?.(ORCHARD)?.expertNote).toEqual(NOTES);
  });

  test('no call of a whole session on a "do less" point whose statement carries notes holds any of them, and every kind of call is made', async () => {
    const calls: ScriptedCall[] = [];
    const record = { onCall: (c: ScriptedCall) => calls.push(c) };

    // The writing: the fit, the situation and every point, the "do less" point among them.
    const written = await generateScenario(new ScriptedProvider(writing((x) => [{ purpose: 'generate_point', reply: x }]), record), lessPlan, content, ID, { clash: true });
    expect(written.ok).toBe(true);
    if (!written.ok) return;
    const sc: Scenario = written.value.scenario;
    expect(sc.points[LESS].depth?.statement).toBe(ORCHARD);
    // The scenario a session stores holds none of the notes: Reflect finds them by the statement id.
    expect(JSON.stringify(sc)).not.toContain(MARKS[0]);
    expect(expertNotes(sc, content)).toEqual(NOTES);

    // A writing whose "do less" point comes back too long: the shortening call.
    const SHORT = 'Zq short reveal.';
    const long = (x: WrittenPoint): ScriptEntry[] => [
      { purpose: 'generate_point', reply: { ...x, reveal: `${x.reveal} ${'zqxv '.repeat(200)}` } },
      { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: SHORT }] } },
      { purpose: 'generate_point', reply: x },
    ];
    const shortened = await generateScenario(new ScriptedProvider(writing(long), record), lessPlan, content, ID, { clash: true });
    expect(shortened.ok).toBe(true);

    // The session on the written scenario, with the key of the point after the "do less" one resting on a fact nobody asks for (as its
    // second notice does), so that the key's free re-ask is on the path (review M4).
    const lacking = sc.points[LESS + 1].notices[1].relies?.[0];
    expect(lacking).toBeDefined();
    // Its other notices rest on nothing here, so its reading lists every notice and the scripted replies keep their length (re-review N2).
    const s2: Scenario = { ...sc, points: sc.points.map((x, i) => (i === LESS + 1 ? { ...x, notices: x.notices.map((m, j) => ({ ...m, relies: j === 0 ? [lacking!] : [] })) } : x)) };
    const c = content.withScenarios([s2]);
    const said = 'Sign it as it stands; the cooperative is the only buyer this season, and we give up a say over delivery dates.';
    // On a "do less" point the reader lists one entry more than the notices: the whole habit, not shown here.
    const quote = (n: number) => ({ specifics: [...Array.from({ length: n }, () => ({ shown: true, quote: 'Sign it as it stands' })), { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'expert' });
    const miss = (n: number) => ({ specifics: Array.from({ length: n + 1 }, () => ({ shown: false, quote: '' })), gap: 'missing_idea', touched: [], placement: 'novice' });
    const n = sc.points[LESS].notices.length;
    // The point after it is pressed in full: a miss there has its follow-up worded by a model.
    const after = sc.points[LESS + 1].notices.length;
    const fullMiss = { specifics: Array.from({ length: after }, () => ({ shown: false, quote: '' })), gap: 'missing_idea', touched: [], placement: 'novice' };
    const p = new ScriptedProvider(
      [
        { purpose: 'match_fact', reply: { fact: null } },
        { purpose: 'read_answer', reply: miss(n) },
        { purpose: 'read_answer', reply: quote(n) },
        { purpose: 'read_answer', reply: fullMiss },
        { purpose: 'read_answer', reply: fullMiss },
        { purpose: 'follow_up', reply: { text: 'Who else would live with this term after it is signed?' } },
        { purpose: 'acknowledge', reply: 'You made the call and said what it gives up.' },
        { purpose: 'draft_note', reply: { note: 'Zq scripted note on the draft.' } },
        { purpose: 'reflect_narrative', reply: 'Zq scripted narrative.' },
        { purpose: 'variant', reply: { note: 'Zq scripted note on the changed fact.' } },
      ],
      record,
    );
    let t = 1;
    let st = startSession(s2, 'guided', t++, 'sess-67');
    st = (await askOwnQuestion(st, s2, 'Who at the cooperative can change the form?', p, t++)).state;
    st = openPoint(toAnalyse(st, t++), c, t++);
    while (st.stage === 'analyse' && st.current < LESS) st = nextPoint(skipPoint(st, c, t++), c, t++);
    expect(st.current).toBe(LESS);
    // On the "do less" point a miss, then the call made (read, then acknowledged).
    st = (await submitAnswer(st, c, 'We should look at the dates.', p, t++)).state;
    st = (await submitAnswer(st, c, said, p, t++)).state;
    st = nextPoint(st.points[LESS].done ? st : skipPoint(st, c, t++), c, t++);
    // On the point after it, a miss: its follow-up is worded (the facts that point relies on come with it, free: ruling R-T20-2).
    expect(st.current).toBe(LESS + 1);
    // That point's key relies on a fact nobody asked for: the first miss is not held against the learner, the fact and the question again
    // with no follow-up (paid run 3, finding 1). The next miss has its follow-up worded.
    expect(uncountedNotices(st, s2, LESS + 1)).toContain(0);
    st = (await submitAnswer(st, c, 'We could just say no.', p, t++)).state;
    expect(st.points[LESS + 1]).toMatchObject({ followUps: 0, gave: expect.arrayContaining([lacking]) });
    expect(st.points[LESS + 1].turns.at(-1)).toEqual({ role: 'mentor', kind: 'question', text: s2.points[LESS + 1].question });
    st = (await submitAnswer(st, c, 'We could still just say no.', p, t++)).state;
    expect(st.points[LESS + 1]).toMatchObject({ followUps: 1, help: ['nudge'] });
    while (st.stage === 'analyse') st = nextPoint(st.points[st.current].done ? st : skipPoint(st, c, t++), c, t++);
    st = (await submitDraft(st, s2, 'Ingrid, sign the form as it stands; we note the delivery dates for renewal.', p, t++)).state;
    st = toReflect(st, t++);
    st = (await tellSession(st, c, p, t++)).state;
    await answerVariant(st, s2, 'It would still hold, since the cooperative stays the only buyer.', p, t++);

    // Every kind of call a session on such a point makes was made, and none of them was told any note.
    const made = new Set<Purpose>(calls.map((x) => x.purpose));
    const KINDS: Purpose[] = ['fit', 'generate_scenario', 'clash_check', 'generate_point', 'shorten', 'review_reveal', 'match_fact', 'read_answer', 'follow_up', 'acknowledge', 'draft_note', 'reflect_narrative', 'variant'];
    expect([...made].sort()).toEqual([...KINDS].sort());
    // The "do less" point's own writing call is among them, and it was told the statement's words, so the notes sat beside them; so was
    // the review pass after the points (Task 68).
    expect(sent(calls.filter((x) => x.purpose === 'generate_point')).some((x) => x.includes('Signs the cooperative form as it stands'))).toBe(true);
    expect(sent(calls.filter((x) => x.purpose === 'review_reveal')).some((x) => x.includes('Signs the cooperative form as it stands'))).toBe(true);
    // So was the clash check after the situation (Task 69).
    expect(sent(calls.filter((x) => x.purpose === 'clash_check')).some((x) => x.includes('Signs the cooperative form as it stands'))).toBe(true);
    for (const text of sent(calls)) {
      for (const note of NOTES) expect(text).not.toContain(note);
      for (const mark of MARKS) expect(text).not.toContain(mark);
    }
  });
});
