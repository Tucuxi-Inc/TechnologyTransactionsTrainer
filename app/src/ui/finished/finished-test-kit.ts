// Test support for the tests of past sessions and the finished view, imported by tests only: a finished session on the frozen
// test content, built with the engine (every point shown, a draft with a note, the changed fact answered, the narrative), with
// the habit records it leaves. On the bundled Friday signature scenario or on a written copy of it (writtenScenario). Nothing
// the app ships imports it.
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { toReflect } from '@/engine/advise';
import { nextPoint, openPoint, pressHelp } from '@/engine/analyse';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { REASON } from '@/engine/picker';
import { applySession, mapMoves, type HabitRecord } from '@/engine/progress';
import { finish } from '@/engine/reflect';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { testContent } from '@/test-content';

export const WRITTEN_ID = 'g-test-1';
export const written = (): Scenario => writtenScenario(WRITTEN_ID);
export const content = (): Content => testContent().withScenarios([written()]);
export const seed = (): Scenario => testContent().scenario('friday-signature');

export const DRAFT = 'Hi Dana. Yes, if the breach cap is a stated sum.';
export const DRAFT_NOTE = 'Your reply gives Dana a condition she can take to Northwind today.';
export const REPLY = 'No. Patient records change the risk.';
export const VARIANT_NOTE = 'With patient records the exposure changes, so the higher cap needs more care.';
export const NARRATIVE = 'Your answers were strongest on who lives with the deal after signing.';

/**
 * A session on `scenario` taken to its end with the engine, finished at `at`. `plan: false` and `map: false` give a session as one
 * stored before M2 kept its plan and before the map was kept; `narrative: false`, one stored before the narrative existed.
 */
export function finishedOn(
  scenario: Scenario,
  id: string,
  at: number,
  { plan = true, map = true, narrative = true }: { plan?: boolean; map?: boolean; narrative?: boolean } = {},
): { session: SessionState; records: HabitRecord[] } {
  const c = testContent().withScenarios(scenario.source === 'seed' ? [] : [scenario]);
  const targets = plan ? scenario.points.map((p) => ({ habit: p.habit, criterion: p.target, reason: REASON.seed })) : undefined;
  let st = startSession(scenario, 'guided', 1, id, targets);
  st = { ...st, asked: [{ question: 'Who else is affected if we agree?', fact: scenario.facts[0].id, reply: scenario.facts[0].text }] };
  st = openPoint(toAnalyse(st, 2), c, 3);
  for (let i = 0; i < scenario.points.length; i++) st = nextPoint(pressHelp(st, c, 'show', 4), c, 5);
  st = toReflect({ ...st, draft: DRAFT, notes: [DRAFT_NOTE] }, 6);
  st = { ...st, variantReply: REPLY, variantNote: VARIANT_NOTE, ...(narrative ? { narrative: NARRATIVE } : {}) };
  const done = finish(st, at);
  const records = applySession([], done, scenario);
  const session = map ? { ...done, map: mapMoves([], done, scenario, (h) => c.sampleOnly(h)) } : done;
  return { session, records };
}
