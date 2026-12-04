// Sample-only cards on screen: the first-run sample still opens on one, a session already begun on a scenario
// that names one still opens and finishes, and Home's map never shows one, while a record on one is kept.
import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import { PLAIN_SEED, SAMPLE_ONLY, SAMPLE_ONLY_MOVE, sampleOnlyAmong, sampleOnlyRaw } from '@/content/fixtures/sample-only';
import { loadContent } from '@/content/load';
import { cardIdsOf } from '@/content/compact';
import { offeredSeeds, pickNext, type Plan } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';
import { seeded } from '@/engine/fixtures/stub-cards';
import type { SessionState } from '@/engine/session';
import type { CallResult, ModelInfo } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { forgetKeys } from '@/store/keys';
import { Home, countsLine } from '@/ui/Home';
import { at, freshStore, mount, movedList, moved, store } from '@/ui/session/session-test-kit';
import { alsoTouched } from '@/ui/session/read/view';
import { nextPoint, openPoint, pressHelp } from '@/engine/analyse';
import { toReflect } from '@/engine/advise';
import { startSession, toAnalyse } from '@/engine/session';
import type { Scenario } from '@/content/schema';
import App from '@/App';

const content = loadContent(sampleOnlyRaw());
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [{ id: 'claude-x', name: 'Claude X' }] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

beforeEach(async () => {
  await freshStore();
  forgetKeys();
});
afterEach(() => {
  vi.unstubAllGlobals();
  forgetKeys();
});

const record = (habit: string, state: HabitRecord['state']): HabitRecord => ({
  habit,
  state,
  evidence: [{ sessionId: `s-${habit}`, scenarioId: 'friday-signature', at: 1, outcome: 'unaided', help: [], quote: '' }],
});
const chipNames = (label: string) => within(screen.getByRole('list', { name: label })).queryAllByRole('listitem').map((li) => li.textContent);

test('the sample still opens on its sample-only card', async () => {
  const { catalog, fetched } = catalogFromRaw(sampleOnlyRaw());
  const sample = catalog.sampleScenario();
  const habit = sample.points[sample.sample!.point].habit;
  expect(catalog.sampleOnly(habit)).toBe(true);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalog} deps={deps()} />);
  // The agreement first (M4 Task 7), then Welcome.
  await user.click(await screen.findByRole('button', { name: 'I agree' }));
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await user.click(await screen.findByRole('button', { name: /New lawyer/ }));
  // The scripted sample, on the card held from the start: its question and its answers.
  expect(await screen.findByText(sample.points[sample.sample!.point].question)).toBeInTheDocument();
  for (const a of sample.sample!.answers) expect(screen.getByRole('button', { name: a.label })).toBeInTheDocument();
  expect(catalog.sampleContent().habit(habit).id).toBe(habit);
  expect(fetched).toEqual([]);
});

test('a scenario that names a sample-only card is not offered as a seed, and a session already begun on it still opens and finishes', async () => {
  const catalog = catalogOf(content);
  const friday = content.scenario('friday-signature');
  expect(sampleOnlyAmong(cardIdsOf(friday)).length).toBeGreaterThan(0);
  // Not offered: the door's first plan is the other reviewed scenario, and once that is done, a written one.
  expect(offeredSeeds(catalog, 'guided').seeds.map((s) => s.id)).toEqual([PLAIN_SEED]);
  const first = pickNext({ content: catalog, level: 'guided', habits: [], finished: [], rng: seeded(3) }) as Plan;
  expect(first).toMatchObject({ source: 'seed', scenarioId: PLAIN_SEED });
  expect(pickNext({ content: catalog, level: 'guided', habits: [], finished: [PLAIN_SEED], rng: seeded(3) })?.source).toBe('generate');

  // A session begun on it before the flag: it opens at Frame.
  await mount(at('frame', 'guided', 'begun'), [], undefined, content);
  expect(screen.getByRole('heading', { name: /Frame/ })).toBeInTheDocument();
  cleanup();

  // And from Reflect, it finishes: Done for now marks it done and saves its habits.
  const { user, onExit } = await mount(at('reflect', 'guided', 'begun'), [], undefined, content);
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  expect((await store.getSession<SessionState>('begun'))!.stage).toBe('done');
  const records = await store.getHabits<HabitRecord>();
  expect(records.map((r) => r.habit).sort()).toEqual([...new Set(friday.points.map((p) => p.habit))].sort());
});

test("Home's map shows no sample-only card, and a record on one is kept in the store", async () => {
  const kept = [record('why-now', 'practised'), record('who-else-is-affected', 'repeated'), record('offer-a-yes-if', 'met'), record('aa-plain', 'practised'), record('cc-plain', 'met')];
  await store.saveHabits(kept);
  const catalog = catalogOf(content);
  render(<Home store={store} catalog={catalog} onStart={vi.fn()} onResume={vi.fn()} />);
  await screen.findByRole('button', { name: 'Give me a scenario' });
  const shown = kept.filter((r) => !SAMPLE_ONLY.has(r.habit));
  expect(chipNames("Habits you've practiced")).toEqual([catalog.name('aa-plain')]);
  expect(chipNames("Habits you've met")).toEqual([catalog.name('cc-plain')]);
  // Counted as the map shows: the sample-only records are not.
  expect(screen.getByText(countsLine(shown))).toBeInTheDocument();
  expect(countsLine(shown)).not.toBe(countsLine(kept));
  // No sample-only card's name is anywhere on Home.
  for (const id of SAMPLE_ONLY) {
    const name = catalog.name(id);
    if (name) expect(screen.queryByText(name)).toBeNull();
  }
  // Kept as they were.
  const byHabit = (rs: HabitRecord[]) => [...rs].sort((a, b) => a.habit.localeCompare(b.habit));
  expect(byHabit(await store.getHabits<HabitRecord>())).toEqual(byHabit(kept));
  cleanup();

  // With only sample-only records (a new browser store), the map is empty and says so.
  await freshStore();
  await store.saveHabits(kept.filter((r) => SAMPLE_ONLY.has(r.habit)));
  render(<Home store={store} catalog={catalog} onStart={vi.fn()} onResume={vi.fn()} />);
  expect(await screen.findByText(countsLine([]))).toBeInTheDocument();
  expect(chipNames("Habits you've practiced")).toEqual([]);
  expect(screen.queryByRole('heading', { name: "Habits you've met" })).toBeNull();
  expect((await store.getHabits<HabitRecord>()).length).toBe(3);
});

/** A session on `scenario` taken to the start of Reflect, as session-test-kit's `at('reflect')` does for Friday signature. */
function atReflect(scenario: Scenario, id: string): SessionState {
  let st = openPoint(toAnalyse(startSession(scenario, 'guided', 1, id), 2), content, 3);
  for (let i = 0; i < scenario.points.length; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
  return toReflect({ ...st, draft: 'Hi Dana.', notes: ['A note.'] }, 6);
}

describe('Reflect and the session map, on a sample-only habit', () => {
  const friday = content.scenario('friday-signature');
  const plain = content.scenario(PLAIN_SEED);
  const finish = async (state: SessionState) => {
    const { user, onExit } = await mount(state, [], undefined, content);
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  };

  test('a session on a scenario whose habits are sample-only shows no map-move line, keeps none on its map and still stores the records', async () => {
    expect(friday.points.every((p) => content.sampleOnly(p.habit))).toBe(true);
    await finish(atReflect(friday, 'begun'));
    const done = (await store.getSession<SessionState>('begun'))!;
    expect(done.stage).toBe('done');
    // What is stored and what is shown agree: no move on a sample-only card.
    expect(done.map).toEqual([]);
    expect(screen.queryByRole('list', { name: 'What moved on your map' })).toBeNull();
    // The habit records are still written.
    const records = await store.getHabits<HabitRecord>();
    expect(records.map((r) => r.habit).sort()).toEqual([...new Set(friday.points.map((p) => p.habit))].sort());
  });

  test('Reflect itself, before the session is finished, lists no move on a sample-only card', async () => {
    await mount(atReflect(friday, 'seen'), [], undefined, content);
    expect(screen.queryByRole('list', { name: 'What moved on your map' })).toBeNull();
    for (const p of friday.points) expect(screen.queryByText(new RegExp(`${content.habit(p.habit).name}: now on your map`))).toBeNull();
  });

  test('a move already stored on a sample-only card is not shown either', async () => {
    const stored = { ...atReflect(friday, 'old'), map: friday.points.map((p) => ({ habit: p.habit, before: null, after: 'practised' as const })) };
    await mount(stored, [], undefined, content);
    expect(screen.queryByRole('list', { name: 'What moved on your map' })).toBeNull();
  });

  test('a touched habit that is sample-only is not listed as also touched, and a teachable one still is', async () => {
    expect(content.sampleOnly(SAMPLE_ONLY_MOVE)).toBe(true);
    expect(friday.points.some((p) => p.habit === SAMPLE_ONLY_MOVE)).toBe(false);
    const st = { ...at('analyse', 'guided', 'margin'), touched: [SAMPLE_ONLY_MOVE, 'aa-plain'] };
    // The content holds both cards, so the name of each can be had; only the sample-only one is left out.
    expect(alsoTouched(st, content)).toEqual([content.habit('aa-plain').name]);
    expect(alsoTouched({ ...st, touched: [SAMPLE_ONLY_MOVE] }, content)).toEqual([]);
  });

  test('on a scenario whose cards are not sample-only, its moves are stored and shown as before', async () => {
    expect(plain.points.some((p) => content.sampleOnly(p.habit))).toBe(false);
    await finish(atReflect(plain, 'plainly'));
    const done = (await store.getSession<SessionState>('plainly'))!;
    const habits = [...new Set(plain.points.map((p) => p.habit))];
    expect(done.map?.map((m) => m.habit)).toEqual(habits);
    expect(moved()).toEqual(habits.map((h) => `${content.habit(h).name}: now on your map at Met`));
    expect(movedList()).toBeInTheDocument();
  });
});
