// A session on the learner's own scenario places an answer on no rung (the lead, 2026-11-23: "No rung, reasoning
// only"): its reader is asked for no placement and sent no levels, its acknowledgement is asked for no sentence about a
// level and told no rung, its narrative is told no rung, and nothing about a level is stored. A written or bundled
// session's prompts are what they were, byte for byte. Every provider is scripted.
import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Rung, Scenario } from '@/content/schema';
import { readAnswer, submitAnswer } from '@/engine/analyse';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { ENDING_FOR_MODEL, type Ending } from '@/engine/ladder';
import { WORTH_PRESSING } from '@/engine/less-point';
import { ownProblems } from '@/engine/own/plan';
import { OWN_RULES } from '@/engine/own/read';
import { OWN_READER_LINE } from '@/engine/own/stages';
import { acknowledgePrompt, readAnswerPrompt, sessionNarrativePrompt } from '@/engine/prompts';
import { narrativeRows, tellSession } from '@/engine/readback';
import type { SessionState } from '@/engine/session';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { openStore } from '@/store/db';
import { testContent } from '@/test-content';
import { ownAt, ownScenario, V, withOwn } from './own-test-kit';

/** What the own plan's size check builds, recorded as it builds it: the acknowledgements and the narratives. */
const built = vi.hoisted(() => [] as { kind: 'ack' | 'narrative'; args: unknown[] }[]);
vi.mock('@/engine/prompts', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/engine/prompts')>();
  return {
    ...real,
    acknowledgePrompt: (...args: Parameters<typeof real.acknowledgePrompt>) => {
      built.push({ kind: 'ack', args });
      return real.acknowledgePrompt(...args);
    },
    sessionNarrativePrompt: (...args: Parameters<typeof real.sessionNarrativePrompt>) => {
      built.push({ kind: 'narrative', args });
      return real.sessionNarrativePrompt(...args);
    },
  };
});
afterEach(() => {
  built.length = 0;
});

const content = testContent();
const sha = (p: { system: string; user: string }) => createHash('sha256').update(`${p.system}\u0000${p.user}`).digest('hex').slice(0, 16);
const RUNGS: Rung[] = ['novice', 'competent', 'expert'];
const ENDINGS = Object.keys(ENDING_FOR_MODEL) as Ending[];

/**
 * Every prompt that carries a level, for every point of every scenario that is not own: the two bundled test scenarios
 * and the written fixture. The reader with nothing found and with every notice but the key found; the acknowledgement
 * with no ladder and with each rung at each ending; the narrative with every rung.
 */
function notOwnPrompts(): Record<string, string> {
  const written = writtenScenario();
  const c = content.withScenarios([written]);
  const scenarios: Scenario[] = [c.scenario('friday-signature'), c.scenario('uptime-promise'), written];
  const out: Record<string, string> = {};
  for (const s of scenarios) {
    s.points.forEach((p, i) => {
      const card = c.habit(p.habit);
      const at = `${s.id}.${i}`;
      out[`${at}.read`] = sha(readAnswerPrompt(s, card, p, 'Support takes the first call.', ['mentor: Q?'], p.notices.map(() => false)));
      out[`${at}.readHeld`] = sha(readAnswerPrompt(s, card, p, 'Support takes the first call.', ['mentor: Q?'], p.notices.map((_, j) => j > 0)));
      out[`${at}.ack`] = sha(acknowledgePrompt(card, 'Support takes', 'Support takes the first call.'));
      const ladders = RUNGS.flatMap((rung) => ENDINGS.map((ending) => sha(acknowledgePrompt(card, 'Support takes', 'Support takes the first call.', undefined, { rung, ending }))));
      out[`${at}.ackLadder`] = sha({ system: ladders.join(','), user: '' });
      // The acknowledgement of the whole habit before the neutral question, and the one after the neutral question on a
      // point pressed in full (a reply to that question, as submitAnswer builds it).
      out[`${at}.ackWhole`] = sha(acknowledgePrompt(card, 'Support takes', 'Support takes the first call.', undefined, undefined, undefined, undefined, true));
      const neutral = { ...p, press: { notice: p.notices.length - 1, question: WORTH_PRESSING, tell: WORTH_PRESSING } };
      out[`${at}.ackNeutral`] = sha(acknowledgePrompt(card, 'Support takes', 'Support takes the first call.', neutral));
    });
  }
  out.narrative = sha(sessionNarrativePrompt(RUNGS.map((rung, i) => ({ habit: `Habit ${i}`, ending: 'with_help', rung, found: ['Named support'], open: ['Named finance'] }))));
  // A point closed on the whole habit where less was the call, and one credited after the neutral question.
  out.narrativeLess = sha(sessionNarrativePrompt([
    { habit: 'Habit A', ending: 'unaided', rung: 'competent', found: [], open: [], wholeOnly: true },
    { habit: 'Habit B', ending: 'with_help', rung: 'expert', found: ['Named support'], open: [], afterQuestion: true },
  ]));
  return out;
}

describe('a written or bundled session', () => {
  test('every prompt of a written or bundled session is byte for byte what it was', () => {
    // Hashed from the code at d9ba311, before an own session stopped asking for a level; every hash agrees with d8f1646~1.
    // The ack, ackLadder, ackNeutral and ackWhole hashes were taken again when the voice's first rule stopped asking the model to
    // name the habit and the acknowledgement's own instruction lost "and name the habit" (Task 11); the read, readHeld and
    // narrative hashes are as they were.
    expect(notOwnPrompts()).toEqual({
      'friday-signature.0.ack': '3d80826c333129ae',
      'friday-signature.0.ackLadder': 'c009bab975142e4d',
      'friday-signature.0.read': '9c16ee23925ca58b',
      'friday-signature.0.readHeld': 'c98208c4d7bf81e0',
      'friday-signature.1.ack': '960c62a760cd3a02',
      'friday-signature.1.ackLadder': '6d2ef44e551f0b30',
      'friday-signature.1.read': '4543502ffb79f798',
      'friday-signature.1.readHeld': '86f4d46b6bdf2430',
      'friday-signature.2.ack': '914d575101da90e8',
      'friday-signature.2.ackLadder': 'ad0522545f57788e',
      'friday-signature.2.read': '9f0cd227471747a0',
      'friday-signature.2.readHeld': '4a52f7cff4e0add8',
      'g-test-1.0.ack': '3d80826c333129ae',
      'g-test-1.0.ackLadder': 'c009bab975142e4d',
      'g-test-1.0.read': '9c16ee23925ca58b',
      'g-test-1.0.readHeld': 'c98208c4d7bf81e0',
      'g-test-1.1.ack': '960c62a760cd3a02',
      'g-test-1.1.ackLadder': '6d2ef44e551f0b30',
      'g-test-1.1.read': '4543502ffb79f798',
      'g-test-1.1.readHeld': '86f4d46b6bdf2430',
      'g-test-1.2.ack': '914d575101da90e8',
      'g-test-1.2.ackLadder': 'ad0522545f57788e',
      'g-test-1.2.read': '2def2fc11ba8a24a',
      'g-test-1.2.readHeld': '4a52f7cff4e0add8',
      narrative: '63a435e5604b9834',
      'uptime-promise.0.ack': '3d80826c333129ae',
      'uptime-promise.0.ackLadder': 'c009bab975142e4d',
      'uptime-promise.0.read': '4e4f3b8411cd0294',
      'uptime-promise.0.readHeld': '25909cc3401b5372',
      // Added in fix round 1, hashed from the code at d8f1646~1 (an archive of that commit, run in a scratch folder).
      'friday-signature.0.ackNeutral': '33b6fe6e4f82ac67',
      'friday-signature.0.ackWhole': '3fee46c6da493648',
      'friday-signature.1.ackNeutral': '1745909a20dff898',
      'friday-signature.1.ackWhole': '89c6166a4f5f1267',
      'friday-signature.2.ackNeutral': '8ea034c7a81b53bf',
      'friday-signature.2.ackWhole': '686dbf83f56222a2',
      'g-test-1.0.ackNeutral': '33b6fe6e4f82ac67',
      'g-test-1.0.ackWhole': '3fee46c6da493648',
      'g-test-1.1.ackNeutral': '1745909a20dff898',
      'g-test-1.1.ackWhole': '89c6166a4f5f1267',
      'g-test-1.2.ackNeutral': '8ea034c7a81b53bf',
      'g-test-1.2.ackWhole': '686dbf83f56222a2',
      'narrativeLess': 'b0f30609d0a87720',
      'uptime-promise.0.ackNeutral': 'eec608fe420f9b57',
      'uptime-promise.0.ackWhole': '3fee46c6da493648',
    });
    // The levels are in what such a session sends, so the pin holds them.
    const s = content.scenario('friday-signature');
    const card = content.habit(s.points[0].habit);
    const read = readAnswerPrompt(s, card, s.points[0], 'An answer.', [], [false, false, false]);
    expect(read.system).toContain('"placement": "novice" | "competent" | "expert"');
    expect(read.system).toContain('Levels for this habit:');
    expect(read.system).toContain(`Novice: ${card.levels.novice.slice(0, 60)}`);
  });

  test("a written session's reader still requires a placement", async () => {
    const s = content.scenario('friday-signature');
    const card = content.habit(s.points[0].habit);
    const reply = { specifics: [{ shown: true, quote: 'Support takes the first' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [] };
    const without = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'read_answer' as const, reply })));
    const answer = 'Support takes the first call.';
    const r = await readAnswer(without, s, card, s.points[0], answer, [], [answer], [null, null, null]);
    expect(r.ok).toBe(false);
    // Asked again each time, and never usable.
    expect(without.calls).toHaveLength(MAX_REASKS + 1);
    const withIt = new ScriptedProvider([{ purpose: 'read_answer', reply: { ...reply, placement: 'competent' } }]);
    const ok = await readAnswer(withIt, s, card, s.points[0], answer, [], [answer], [null, null, null]);
    expect(ok.ok && ok.value.placement).toBe('competent');
  });
});

describe('an own session', () => {
  const os = ownScenario();
  const oc = withOwn(os);
  const card0 = oc.habit(os.points[0].habit);
  const HIT = 'Support and finance carry the cost after the exit.';
  const readOf = (extra: Record<string, unknown> = {}): ScriptEntry => ({
    purpose: 'read_answer',
    reply: { specifics: [{ shown: true, quote: 'Support and finance carry' }], gap: 'none', touched: [], ...extra },
  });
  /** The start of each level line of the card: what any prompt carrying the levels holds. */
  const levelLines = (card: typeof card0) => [card.levels.novice, card.levels.competent, card.levels.expert].map((l) => l.slice(0, 60));

  test("the reader's prompt in an own session asks for no placement and sends no levels", () => {
    for (const found of [[false], [true]]) {
      const { system, user } = readAnswerPrompt(os, card0, os.points[0], 'An answer.', ['mentor: Q?'], found);
      expect(system).not.toContain('placement');
      expect(system).not.toMatch(/novice|competent|expert|levels?\b/i);
      expect(system + user).not.toContain('Levels for this habit');
      for (const line of levelLines(card0)) expect(system + user).not.toContain(line);
      // What it does ask for is all there: the notices, the gap, the habits touched, under the own rules.
      expect(system).toContain('{ "specifics": [{ "shown": boolean, "quote": "<the learner\'s words, or empty>" }, ...], "gap": "none" | "missing_idea" | "misapplied" | "misconception" | "incomplete", "touched": ["<habit card id>", ...] }');
      expect(system).toContain(OWN_READER_LINE);
      expect(system).toContain(OWN_RULES);
      expect(system).toContain(`Habit: ${card0.name}`);
    }
  });

  test('a reading without a placement is usable in an own session, and one with a placement stores none', async () => {
    for (const extra of [{}, { placement: 'expert' }, { placement: 'not a rung' }]) {
      const p = new ScriptedProvider([readOf(extra)]);
      const r = await readAnswer(p, os, card0, os.points[0], HIT, [], [HIT], [null]);
      expect(r.ok, JSON.stringify(extra)).toBe(true);
      if (!r.ok) continue;
      expect(r.value.shows).toEqual([true]);
      expect('placement' in r.value, JSON.stringify(extra)).toBe(false);
      // Read once: a placement in the reply is never a reason to ask again.
      expect(p.calls).toHaveLength(1);
    }
    // Through the session: the point is credited, and stores no placement.
    for (const extra of [{}, { placement: 'expert' }]) {
      const p = new ScriptedProvider([readOf(extra), { purpose: 'acknowledge', reply: 'You named support and finance as the ones who carry the exit.' }]);
      const { state } = await submitAnswer(ownAt('analyse'), oc, HIT, p, 10, undefined, undefined, undefined, V);
      expect(state.points[0].done).toBe(true);
      expect(state.points[0].read?.found[0]?.text).toBe('Support and finance carry');
      expect(state.points[0].read?.placement, JSON.stringify(extra)).toBeNull();
    }
  });

  test('the acknowledgement in an own session is asked for one paragraph and is told no rung', async () => {
    const p = new ScriptedProvider([readOf({ placement: 'expert' }), { purpose: 'acknowledge', reply: 'You named support and finance as the ones who carry the exit.' }]);
    await submitAnswer(ownAt('analyse'), oc, HIT, p, 10, undefined, undefined, undefined, V);
    const acks = p.calls.filter((x) => x.purpose === 'acknowledge');
    expect(acks).toHaveLength(1);
    const { system, user } = acks[0];
    expect(system).toContain("Write one or two sentences of plain text, with no markdown and no JSON. Say what the answer shows of the habit, in the learner's own words, and name the habit. Say nothing about the matter itself. Do not ask a question.");
    expect(system).not.toMatch(/blank line|level|reads at|move it up/i);
    expect(system + user).not.toMatch(/reads as|next level|Novice|Competent|Expert/);
    for (const line of levelLines(card0)) expect(system + user).not.toContain(line);
    // What it is given is the own acknowledgement with no ladder, exactly.
    expect({ system, user }).toEqual(acknowledgePrompt(card0, 'Support and finance carry', HIT, undefined, undefined, OWN_RULES, undefined, false, 'unaided'));
    // An own acknowledgement cannot be given a ladder.
    expect(() => acknowledgePrompt(card0, 'q', HIT, undefined, { rung: 'competent', ending: 'unaided' }, OWN_RULES)).toThrow(/own/);
  });

  /** Every acknowledgement call of an own point credited at once, and of one credited after a follow-up; the first is refused once. */
  async function ownAcks() {
    const ACK = 'You named support and finance as the ones who carry the exit.';
    const refused = 'You named Priya Raman as the one who carries it.';
    const at = new ScriptedProvider([readOf(), { purpose: 'acknowledge', reply: refused }, { purpose: 'acknowledge', reply: ACK }]);
    const first = await submitAnswer(ownAt('analyse'), oc, HIT, at, 10, undefined, undefined, undefined, V);
    const miss: ScriptEntry = { purpose: 'read_answer', reply: { specifics: [{ shown: false, quote: '' }], gap: 'missing_idea', touched: [] } };
    const helped = new ScriptedProvider([miss, { purpose: 'follow_up', reply: 'Who else would feel this exit?' }, readOf(), { purpose: 'acknowledge', reply: ACK }]);
    let st = (await submitAnswer(ownAt('analyse'), oc, 'The sales lead decides.', helped, 10, undefined, undefined, undefined, V)).state;
    st = (await submitAnswer(st, oc, HIT, helped, 11, undefined, undefined, undefined, V)).state;
    return {
      first: { state: first.state, calls: at.calls.filter((x) => x.purpose === 'acknowledge') },
      helped: { state: st, calls: helped.calls.filter((x) => x.purpose === 'acknowledge') },
    };
  }
  const NOTHING_OF_A_LEVEL = [/novice|competent|expert/i, /\blevels?\b/i, /reads as/i, /move it up/i, /second|paragraph|blank line/i];

  test('the own acknowledgement is told how the point went and nothing about a level', async () => {
    const { first, helped } = await ownAcks();
    expect(first.state.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
    expect(helped.state.points[0]).toMatchObject({ done: true, outcome: 'with_help' });
    // The first is asked again after a refusal: both asks are told it.
    expect(first.calls).toHaveLength(2);
    expect(helped.calls).toHaveLength(1);
    for (const [calls, went] of [[first.calls, ENDING_FOR_MODEL.unaided], [helped.calls, ENDING_FOR_MODEL.with_help]] as const) {
      for (const { system, user } of calls) {
        expect(user).toContain(`POINT\nHow the point went: ${went}`);
        // The one line in the point slot: no rung, no level line, no next level.
        expect(user.split('POINT\n')[1].split('\n\n')[0]).toBe(`How the point went: ${went}`);
        // The re-ask carries the device's existing words on what was refused ("a word that reads as one"), which are about
        // names: searched without them, it is the prompt as built.
        const told = `${system}\n${user.replace(/RECENT CONVERSATION\n[\s\S]*?\n\n(?=LEARNER\n)/, '')}`;
        for (const word of NOTHING_OF_A_LEVEL) expect(told, String(word)).not.toMatch(word);
        for (const line of levelLines(card0)) expect(told).not.toContain(line);
      }
    }
  });

  test('it is told not to say the key idea came after a question unless that is how the point went', async () => {
    const RULE = 'Do not say the key idea came after a question unless "How the point went" says it did.';
    const { first, helped } = await ownAcks();
    for (const { system } of [...first.calls, ...helped.calls]) {
      expect(system.split('\n')).toContain(RULE);
      // Only that rule of the ladder's five comes back.
      expect(system).not.toMatch(/Then a blank line|level lines|partial|next level/);
    }
    // The same words a written session is told.
    expect(acknowledgePrompt(content.habit('who-else-is-affected'), 'q', HIT, undefined, { rung: 'competent', ending: 'with_help' }).system.split('\n')).toContain(RULE);
  });

  test('no sentence about a level is stored on an own point', async () => {
    const SAID = 'You named support and finance as the ones who carry the exit.';
    const p = new ScriptedProvider([readOf({ placement: 'competent' }), { purpose: 'acknowledge', reply: `${SAID}\n\nThe answer reads at this level because it names who carries the cost.` }]);
    const { state } = await submitAnswer(ownAt('analyse'), oc, HIT, p, 10, undefined, undefined, undefined, V);
    const pt = state.points[0];
    expect(pt.done).toBe(true);
    expect(pt.read?.reason).toBeNull();
    expect(pt.read?.placement).toBeNull();
    expect(JSON.stringify(state)).not.toContain('reads at this level');
  });

  test('the narrative in an own session is told no rung', async () => {
    // A session stored before this build: its first point credited unaided and placed Expert, with a sentence on why.
    const base = ownAt('reflect');
    const stored: SessionState = {
      ...base,
      points: base.points.map((pt, i) =>
        i === 0
          ? { ...pt, outcome: 'unaided' as const, followUps: 0 as const, read: { found: [{ answer: 0, start: 0, end: 25, text: 'Support and finance carry' }], placement: 'expert' as const, reason: 'It reads as Expert.', dropped: 0 }, turns: [{ role: 'learner' as const, text: HIT }] }
          : pt,
      ),
    };
    const rows = narrativeRows(stored, oc);
    expect(rows.map((r) => r.rung)).toEqual(rows.map(() => null));
    // (No "habit" in the line: an own narrative that speaks of a habit by no name of the session's is asked for once more.)
    const p = new ScriptedProvider([{ purpose: 'reflect_narrative', reply: 'The answers showed most on who carries the exit.' }]);
    await tellSession(stored, oc, p, 20, undefined, undefined, V);
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].user).not.toMatch(/reads as|Novice|Competent|Expert/);
    expect(p.calls[0].user).toContain('the answer found the key idea at the first ask, with no help.');
    // Nothing stored on the point is rewritten.
    expect(stored.points[0].read?.placement).toBe('expert');
    // A written session's narrative is still told its rung.
    const ws = content.scenario('friday-signature');
    const wst: SessionState = { ...stored, scenarioId: ws.id, points: ws.points.map((_, i) => stored.points[i] ?? stored.points[1]) };
    expect(narrativeRows(wst, content)[0].rung).toBe('expert');
  });

  test("the own plan's size check builds the prompts an own session sends", () => {
    built.length = 0;
    expect(ownProblems(os, oc, V)).toEqual([]);
    const acks = built.filter((b) => b.kind === 'ack');
    const narratives = built.filter((b) => b.kind === 'narrative');
    expect(acks.length).toBeGreaterThan(0);
    expect(narratives.length).toBeGreaterThan(0);
    // Every acknowledgement it builds is an own one with no ladder; every narrative row has no rung.
    for (const a of acks) {
      expect(a.args[4]).toBeUndefined();
      expect(a.args[5]).toBe(OWN_RULES);
      // Told how the point went, at its longest wording, as an own credit is.
      const longest = (Object.keys(ENDING_FOR_MODEL) as Ending[]).reduce((x, y) => (ENDING_FOR_MODEL[y].length > ENDING_FOR_MODEL[x].length ? y : x));
      expect(a.args[8]).toBe(longest);
    }
    for (const n of narratives) {
      const rows = n.args[0] as { rung: Rung | null }[];
      expect(rows.length).toBe(os.points.length);
      for (const r of rows) expect(r.rung).toBeNull();
      expect(n.args[1]).toBe(OWN_RULES);
    }
  });

  test('export and import of an own session keep its points as stored', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    try {
      const store = await openStore();
      // One built now (no placement), and one stored before this build (a placement and a sentence on why).
      const p = new ScriptedProvider([readOf({ placement: 'expert' }), { purpose: 'acknowledge', reply: 'You named support and finance as the ones who carry the exit.' }]);
      const now = (await submitAnswer(ownAt('analyse', os, 'now'), oc, HIT, p, 10, undefined, undefined, undefined, V)).state;
      const before: SessionState = { ...now, id: 'before', points: now.points.map((pt, i) => (i === 0 ? { ...pt, read: { ...pt.read!, placement: 'competent', reason: 'It reads as Competent.' } } : pt)) };
      await store.saveScenario(os);
      await store.saveSession(now);
      await store.saveSession(before);
      const file = JSON.parse(JSON.stringify(await store.exportAll()));
      await store.eraseAll();
      expect(await store.getSession('now')).toBeUndefined();
      await store.importAll(file);
      const back = await store.getSession<SessionState>('now');
      expect(back?.points).toEqual(now.points);
      expect(back?.points[0].read?.placement).toBeNull();
      expect(back?.points[0].read?.reason).toBeNull();
      expect((await store.getSession<SessionState>('before'))?.points).toEqual(before.points);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
