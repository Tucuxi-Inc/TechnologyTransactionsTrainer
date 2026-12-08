// How both depth gates tell a triage's session (ruling R39): by its mark first, whatever the triages hold, and otherwise through a
// triage's issues, as before the mark. A mark whose triage is missing or does not read, or a mark that is not an id, is unreadable:
// the gates refuse such a session, and nothing is opened on a guess.
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { depthOf } from './DepthHeld';

const linked: Triage = { ...TRIAGE, step: 'depth', issues: TRIAGE.issues.map((i, n) => (n === 0 ? { ...i, depth: { scenarioId: 'own-depth', sessionId: 'sess-depth' } } : i)) };
const unlinked: Triage = { ...TRIAGE, step: 'depth' };
const holding = (session: unknown, ...triages: unknown[]): Pick<Store, 'allTriages' | 'getSession'> => ({
  allTriages: async <T,>() => triages as T[],
  getSession: async <T,>() => session as T,
});
const session = (extra: object = {}) => ({ id: 'sess-depth', stage: 'frame', updatedAt: 1, ...extra });

test.each<[string, unknown, unknown[]]>([
  ['its triage is missing', TRIAGE.id, []],
  ['its triage does not read', TRIAGE.id, [{ id: TRIAGE.id, issues: 'not a list' }]],
  ['only another triage reads', TRIAGE.id, [{ ...linked, id: 'tri-other' }]],
  ['the mark is not a string', 42, [linked]],
  ['the mark is empty', '', [linked]],
  ['the mark is null', null, [linked]],
])('a marked session is unreadable when %s', async (_why, mark, triages) => {
  expect(await depthOf(holding(session({ triageId: mark }), ...triages), 'sess-depth')).toEqual({ kind: 'unreadable' });
}); // fails if a marked session whose triage cannot be found or read, or whose mark is no id, is passed or looked up by its links

test("a marked session is its triage's when that triage reads, whether or not an issue links to it", async () => {
  expect(await depthOf(holding(session({ triageId: TRIAGE.id }), { id: 'junk' }, unlinked), 'sess-depth')).toEqual({ kind: 'triage', triage: unlinked });
}); // fails if the mark is not followed to its triage

test("an unmarked session is a triage's through the triage's issues, and no triage's otherwise; a missing session is unmarked", async () => {
  expect(await depthOf(holding(session(), { id: 'junk' }, linked), 'sess-depth')).toEqual({ kind: 'triage', triage: linked });
  expect(await depthOf(holding(undefined, linked), 'sess-depth')).toEqual({ kind: 'triage', triage: linked });
  expect(await depthOf(holding(session(), unlinked), 'sess-depth')).toEqual({ kind: 'none' });
}); // fails if the lookup through the triage's issues is dropped for sessions with no mark
