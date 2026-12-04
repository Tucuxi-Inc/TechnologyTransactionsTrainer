// A stored scenario's statements are read again by statement id at load (R-T20-3, R3; re-review N4): a scenario written before the lead
// confirmed a statement shows the label the statement has now, over the words it has now. Made-up statements of the frozen test content only.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { catalogOf } from '@/content/catalog';
import { withCurrentMarks } from '@/content/current-marks';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { lessScenario } from '@/engine/fixtures/less-scenario';
import { depthSourceLine, MODEL_REASON } from '@/engine/less-point';
import { openStore, type Store } from '@/store/db';
import { testContent } from '@/test-content';
import { sessionContent } from '@/ui/session/sessionContent';

const content = testContent();
const index = content.depth();
const prose = (id: string) => content.depthProse?.(id) ?? null;
const KITE = 'zq46kite'; // offer-a-yes-if, lightly: a model's, reworded and confirmed in the test file
const FERRY = 'zq41ferry'; // why-now, lightly: a model's, not confirmed
const BRIDGE = 'zq45bridge'; // who-else-is-affected, in full: the expert's own
const CTX = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' } as const;

/** The written Friday scenario as an earlier build stored it: its third point "lightly" on the kite statement, marked a model's unreviewed call. */
function storedBefore(id = 'g-marks'): Scenario {
  const base = writtenScenario(id);
  return ScenarioSchema.parse({
    ...base,
    context: CTX,
    points: base.points.map((p, i) =>
      i === 2
        ? { ...p, depth: { level: 'lightly', statement: KITE, when: 'The stakes are low here.', does: 'Asks for one stated number.', tags: [{ dimension: 'stakes', pole: 'low' }], call: 'model', detail: 'model', placed: false } }
        : i === 0
          ? { ...p, ask: { basis: { statement: BRIDGE, when: 'Others carry it after the sale.', call: 'model', placed: false } } }
          : p),
  });
}

describe('statement marks are read again at load', () => {
  test('the index holds the statements this test needs, as the test says', () => {
    const kite = index['offer-a-yes-if']?.find((e) => e.id === KITE);
    expect(kite).toMatchObject({ level: 'lightly', call: 'confirmed', detail: 'confirmed', reworded: true });
    expect(index['why-now']?.find((e) => e.id === FERRY)).toMatchObject({ call: 'model' });
    expect(index['who-else-is-affected']?.find((e) => e.id === BRIDGE)).toMatchObject({ level: 'full', call: 'expert' });
  });

  test('a statement the lead has since confirmed shows the confirmed label over its current words; a basis likewise', () => {
    const old = storedBefore();
    expect(depthSourceLine(old.points[2].depth!)).toBe('An AI model drafted this call. The expert has not reviewed it.');
    const now = withCurrentMarks(old, index, prose);
    const kite = index['offer-a-yes-if']!.find((e) => e.id === KITE)!;
    expect(now.points[2].depth).toMatchObject({ call: 'confirmed', detail: 'confirmed', reworded: true, placed: kite.placed });
    expect(depthSourceLine(now.points[2].depth!)).toContain('An AI model drafted this; the expert reworded and confirmed it.');
    expect(now.points[0].ask!.basis).toMatchObject({ call: 'expert' });
    // The words they label are the statement's words now, not the words stored (re-review N4).
    expect(now.points[2].depth).toMatchObject({ when: prose(KITE)!.when, does: prose(KITE)!.does });
    expect(now.points[2].depth!.when).not.toBe(old.points[2].depth!.when);
    expect(now.points[0].ask!.basis!.when).toBe(prose(BRIDGE)!.when);
    // Every other field as stored, and the result still a scenario.
    const { call: _c, detail: _d, placed: _p, reworded: _r, when: _w, does: _o, ...kept } = now.points[2].depth as Record<string, unknown>;
    const { call: _c2, detail: _d2, placed: _p2, reworded: _r2, when: _w2, does: _o2, ...stored } = old.points[2].depth as Record<string, unknown>;
    expect(kept).toEqual(stored);
    expect(ScenarioSchema.safeParse(now).success).toBe(true);
  });

  test('a placement the lead confirmed after the scenario was written is picked up at load; one he has not shows the plain line', () => {
    const withMark = (confirmed: boolean) =>
      Object.fromEntries(Object.entries(index).map(([h, es]) => [h, es.map((e) => (e.id === KITE || e.id === BRIDGE ? { ...e, placed: true, ...(confirmed ? { placedConfirmed: true as const } : {}) } : e))]));
    // Written when the placement was a model's, unconfirmed.
    const old = ScenarioSchema.parse({ ...storedBefore(), points: storedBefore().points.map((p, i) => (i === 2 ? { ...p, depth: { ...p.depth!, placed: true } } : i === 0 ? { ...p, ask: { basis: { ...p.ask!.basis!, placed: true } } } : p)) });
    expect(depthSourceLine(old.points[2].depth!)).toContain('An AI model matched it to this habit.');
    const unconfirmed = withCurrentMarks(old, withMark(false), prose);
    expect(unconfirmed.points[2].depth).not.toHaveProperty('placedConfirmed');
    expect(depthSourceLine(unconfirmed.points[2].depth!)).toMatch(/An AI model matched it to this habit\.$/);
    const now = withCurrentMarks(old, withMark(true), prose);
    expect(now.points[2].depth).toMatchObject({ placed: true, placedConfirmed: true });
    expect(depthSourceLine(now.points[2].depth!)).toMatch(/An AI model matched it to this habit, and the expert confirmed it\.$/);
    expect(now.points[0].ask!.basis).toMatchObject({ placed: true, placedConfirmed: true });
    expect(ScenarioSchema.safeParse(now).success).toBe(true);
    // A stored mark the index no longer holds is dropped with the rest of the marks.
    expect(withCurrentMarks(now, withMark(false), prose).points[2].depth).not.toHaveProperty('placedConfirmed');
  });

  test('older stored data without the mark reads as it did', () => {
    const old = storedBefore();
    const now = withCurrentMarks(old, index, prose);
    expect(JSON.stringify(now)).not.toContain('placedConfirmed');
    expect(JSON.stringify(old)).not.toContain('placedConfirmed');
  });

  test('marks and words go together: a statement whose words are not to hand keeps its stored marks and words, never a mix (N4)', () => {
    const old = storedBefore();
    const none = withCurrentMarks(old, index, () => null);
    expect(none).toBe(old);
    // The basis's words to hand, the kite's not: the basis is read again, the kite stays wholly as stored.
    const some = withCurrentMarks(old, index, (id) => (id === BRIDGE ? prose(id) : null));
    expect(some.points[2].depth).toEqual(old.points[2].depth);
    expect(some.points[0].ask!.basis).toMatchObject({ call: 'expert', when: prose(BRIDGE)!.when });
    // Words that would make the point invalid (too long): the point is kept as stored, marks and words together.
    const long = withCurrentMarks(old, index, (id) => (id === KITE ? { ...prose(id)!, when: 'w'.repeat(400) } : null));
    expect(long.points[2].depth).toEqual(old.points[2].depth);
  });

  test('a statement the index does not hold, or holds unreviewed, keeps its marks; nothing to change gives the same object', () => {
    const old = storedBefore();
    const gone = { ...old, points: old.points.map((p, i) => (i === 2 ? { ...p, depth: { ...p.depth!, statement: 'zq99gone' } } : i === 0 ? { ...p, ask: undefined } : p)) };
    expect(withCurrentMarks(gone, index, prose)).toBe(gone);
    expect(withCurrentMarks(old, {}, prose)).toBe(old);
    const current = withCurrentMarks(old, index, prose);
    expect(withCurrentMarks(current, index, prose)).toBe(current);
    // A basis the index has as a model's stays a model's, and keeps its reason line.
    const ferryIndex = { 'who-else-is-affected': [{ ...index['who-else-is-affected']!.find((e) => e.id === BRIDGE)!, call: 'model' as const }] };
    expect(withCurrentMarks({ ...old, points: [old.points[0]] }, ferryIndex, prose).points[0].ask!.basis!.call).toBe('model');
    expect(MODEL_REASON).toContain('has not reviewed');
    // An index that calls a "do less" statement other than "lightly" a model's is not used: the schema allows that only on "lightly".
    const less = lessScenario('f-who');
    const d = less.points[0].depth! as { instead: 'sign'; insteadSays: string; givesUp: string; noteForLater: string; when: string };
    const bad = { [less.points[0].habit]: [{ id: less.points[0].depth!.statement, level: 'none' as const, instead: 'sign' as const, tags: [], call: 'model' as const, detail: 'model' as const, placed: false }] };
    const words = () => ({ when: d.when, instead: d.instead, insteadSays: d.insteadSays, givesUp: d.givesUp, noteForLater: d.noteForLater });
    expect(withCurrentMarks(less, bad, words)).toBe(less);
  });

  test('a session on a stored scenario gets the current marks; the store keeps the scenario as written', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store: Store = await openStore();
    const old = storedBefore('g-marks-stored');
    await store.saveScenario(old);
    const r = await sessionContent(catalogOf(content), store, old.id);
    expect(r.kind).toBe('ready');
    if (r.kind !== 'ready') return;
    expect(r.scenario.points[2].depth).toMatchObject({ call: 'confirmed', reworded: true, when: prose(KITE)!.when });
    expect(r.content.scenario(old.id).points[2].depth).toMatchObject({ call: 'confirmed' });
    expect((await store.getScenario<Scenario>(old.id))!.points[2].depth).toMatchObject({ call: 'model' });
    vi.unstubAllGlobals();
  });
});
