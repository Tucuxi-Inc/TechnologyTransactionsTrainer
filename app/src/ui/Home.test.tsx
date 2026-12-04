import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import { rawTestContent, testContent } from '@/test-content';
import { LEVEL_FOR } from '@/engine/sample';
import { nextPoint, openPoint, pressHelp } from '@/engine/analyse';
import type { Scenario } from '@/content/schema';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import type { HabitRecord } from '@/engine/progress';
import { openStore, type Store } from '@/store/db';
import { offeredSeeds, pickNext, REASON, type GeneratePlan, type Plan } from '@/engine/picker';
import type { Context } from '@/content/context-poles';
import { decoyFits, depthEntriesOf, kindOf, usable } from '@/content/depth';
import { depthBlockOf } from '@/engine/less-point';
import { seeded } from '@/engine/fixtures/stub-cards';
import { contrastCases, contrastContent, contrastHistory, EARLIER_ID, earlierWithoutContext, placeCalls, unplaced } from '@/engine/fixtures/contrast-before-flip';
import contrastBefore from '@/engine/fixtures/contrast-before-flip.json';
import { recordedCases, recordedContents, recordedHistory } from '@/engine/fixtures/plans-before-less';
import before from '@/engine/fixtures/plans-before-less.json';
import { LENSES } from '@/engine/variety';
import { heldForLookAlike } from '@/ui/session/sessionContent';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { sampleOnlyRaw } from '@/content/fixtures/sample-only';
import { Home, lookAlikeLine, OFFER_LESS_LINE, RAISED_LINE } from './Home';
import { StrictMode } from 'react';
import type { Outcome } from '@/engine/session';
import { adjustment } from '@/engine/levels';
import { DeleteOwn } from '@/ui/own/DeleteOwn';
import { ownScenario } from '@/engine/own/own-test-kit';
import { CHOICE_NOT_SAVED } from '@/ui/copy-batch-1';

const content = testContent();
const seed = content.seeds('guided')[0];

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => vi.unstubAllGlobals());

const record = (habit: string, state: HabitRecord['state'], scenarioId = seed.id): HabitRecord => ({
  habit,
  state,
  evidence: [{ sessionId: `s-${habit}`, scenarioId, at: 1, outcome: 'unaided', help: [], quote: '' }],
});

/** The plan the last press of a door passed up. */
const started = (onStart: unknown) => vi.mocked(onStart as (plan: Plan) => void).mock.calls.at(-1)?.[0] as Plan;
const seedPlan = (id: string) => expect.objectContaining({ source: 'seed', scenarioId: id });

function renderHome(over: Partial<Parameters<typeof Home>[0]> = {}) {
  const props = { store, catalog: catalogOf(content), onStart: vi.fn(), onResume: vi.fn(), ...over };
  render(<Home {...props} />);
  return props;
}

test('Give me a scenario starts the first unfinished seed for the learner’s level', async () => {
  const { onStart } = renderHome();
  await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(onStart).toHaveBeenCalledWith(seedPlan(seed.id));
  expect(started(onStart).targets).toEqual(seed.points.map((p) => ({ habit: p.habit, criterion: p.target, reason: REASON.seed })));
});

test('Bring my own is shown, disabled, and says it is coming in a later build', async () => {
  renderHome();
  expect(await screen.findByRole('button', { name: 'Bring my own' })).toBeDisabled();
  expect(screen.getByText('In a later build')).toBeInTheDocument();
});

test('with nothing practiced, the counts line says so and no chips show', async () => {
  renderHome();
  expect(await screen.findByText('Nothing practiced yet. Your first scenario starts the map.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: "Habits you've practiced" })).toBeInTheDocument();
  expect(screen.queryAllByRole('listitem')).toHaveLength(0);
});

test('habit chips use the cards’ names and the counts line counts practiced and repeated', async () => {
  await store.saveHabits([
    record('who-else-is-affected', 'practised'),
    record('why-now', 'repeated'),
    record('offer-a-yes-if', 'met'),
  ]);
  renderHome();
  expect(await screen.findByText('1 practiced, 1 repeated, none taught back yet.')).toBeInTheDocument();
  const names = (list: string) =>
    within(screen.getByRole('list', { name: list }))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
      .sort();
  // Only practiced and repeated habits sit under "practiced", so the chips agree with the counts.
  expect(names("Habits you've practiced")).toEqual(['Who else is affected', 'Why now']);
  expect(screen.getByRole('heading', { name: "Habits you've met" })).toBeInTheDocument();
  expect(names("Habits you've met")).toEqual(['Offer a yes-if']);
  const met = within(screen.getByRole('list', { name: "Habits you've met" })).getByText('Offer a yes-if');
  expect(met.getAttribute('style') ?? '').not.toContain('lantern');
});

test('when every seed for the level is finished, the same door passes up a plan to write one', async () => {
  await store.saveSession({ ...startSession(seed, 'guided', 5, 'done-once'), stage: 'done' });
  await store.saveHabits([record('who-else-is-affected', 'practised', seed.id)]);
  const { onStart } = renderHome();
  await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  const plan = started(onStart);
  expect(plan).toMatchObject({ source: 'generate', level: 'guided' });
  expect(screen.queryByText("You've finished the scenarios for your level in this build.")).toBeNull();
  expect(screen.queryByRole('button', { name: 'Do one again' })).toBeNull();
});

test('an unfinished session offers Pick up where you left off', async () => {
  const s = startSession(seed, 'guided', 5, 'abc');
  await store.saveSession(s);
  const { onResume } = renderHome();
  await userEvent.click(await screen.findByRole('button', { name: /Pick up where you left off/ }));
  expect(onResume).toHaveBeenCalledWith('abc');
});

test('Give me a scenario resumes an unfinished session of that same seed rather than starting a second one', async () => {
  await store.saveSession(startSession(seed, 'guided', 5, 'abc'));
  const { onStart, onResume } = renderHome();
  await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(onResume).toHaveBeenCalledWith('abc');
  expect(onStart).not.toHaveBeenCalled();
});

test('no Pick up offer when there is no unfinished session', async () => {
  renderHome();
  await screen.findByRole('button', { name: 'Give me a scenario' });
  expect(screen.queryByRole('button', { name: /Pick up where you left off/ })).toBeNull();
});

test('Home warns when the store is not persistent, and not otherwise', async () => {
  const first = render(<Home store={store} catalog={catalogOf(content)} onStart={() => {}} onResume={() => {}} />);
  await screen.findByRole('button', { name: 'Give me a scenario' });
  expect(screen.queryByText("Your progress won't be saved in this window.")).toBeNull();
  first.unmount();
  renderHome({ store: { ...store, persistent: false } });
  expect(await screen.findByText("Your progress won't be saved in this window.")).toBeVisible();
});

test('a failed load still shows both doors', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failing: Store = { ...store, getHabits: () => Promise.reject(new Error('idb down')) };
  renderHome({ store: failing });
  expect(await screen.findByRole('button', { name: 'Give me a scenario' })).toBeEnabled();
  await waitFor(() => expect(warn).toHaveBeenCalled());
  warn.mockRestore();
});

test('Home never says nothing leaves the computer', async () => {
  const { container } = render(<Home store={store} catalog={catalogOf(content)} onStart={() => {}} onResume={() => {}} />);
  await screen.findByRole('button', { name: 'Give me a scenario' });
  expect(container.textContent).not.toMatch(/nothing leaves|stays on this computer/i);
});

test('with only met habits, the practiced row is empty and the met row lists them', async () => {
  await store.saveHabits([record('why-now', 'met')]);
  renderHome();
  expect(await screen.findByText('0 practiced, 0 repeated, none taught back yet.')).toBeInTheDocument();
  expect(within(screen.getByRole('list', { name: "Habits you've practiced" })).queryAllByRole('listitem')).toHaveLength(0);
  expect(within(screen.getByRole('list', { name: "Habits you've met" })).getByText('Why now')).toBeInTheDocument();
});

test('a double press of Give me a scenario starts one session, and the button is disabled meanwhile', async () => {
  let finish!: (ok: boolean) => void;
  const onStart = vi.fn(() => new Promise<boolean>((r) => (finish = r)));
  renderHome({ onStart });
  const button = await screen.findByRole('button', { name: 'Give me a scenario' });
  button.click();
  button.click();
  await waitFor(() => expect(button).toBeDisabled());
  expect(onStart).toHaveBeenCalledTimes(1);
  finish(true);
});

test('while a start pressed by key is out, focus is on the heading, not on the disabled door, and stays there if it fails', async () => {
  let finish!: (ok: boolean) => void;
  const onStart = vi.fn(() => new Promise<boolean>((r) => (finish = r)));
  renderHome({ onStart });
  const button = await screen.findByRole('button', { name: 'Give me a scenario' });
  const heading = screen.getByRole('heading', { name: 'What would you like to work on?' });
  button.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(button).toBeDisabled());
  expect(heading).toHaveFocus();
  finish(false);
  await screen.findByText("That scenario couldn't be started. Try again.");
  expect(heading).toHaveFocus();
});

test('a failed start says so politely and the button works again', async () => {
  const onStart = vi.fn(async () => false);
  renderHome({ onStart });
  await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  const line = await screen.findByText("That scenario couldn't be started. Try again.");
  expect(line).toHaveAttribute('aria-live', 'polite');
  expect(screen.getByRole('button', { name: 'Give me a scenario' })).toBeEnabled();
  onStart.mockImplementation(async () => true);
  await userEvent.click(screen.getByRole('button', { name: 'Give me a scenario' }));
  expect(screen.queryByText("That scenario couldn't be started. Try again.")).toBeNull();
});

test('focus lands on the heading when Home appears', async () => {
  renderHome();
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toHaveFocus();
});

const FALLBACK_LINE = "This build's scenarios are written with extra guidance. More levels arrive in a later build.";

test.each(Object.entries(LEVEL_FOR))('starting point %s (level %s) can start a scenario from Home', async (_point, level) => {
  await store.saveSettings({ level });
  const onStart = vi.fn();
  renderHome({ onStart });
  const button = await screen.findByRole('button', { name: 'Give me a scenario' });
  expect(button).toBeEnabled();
  expect(screen.queryByText("You've finished the scenarios for your level in this build.")).toBeNull();
  await userEvent.click(button);
  expect(onStart).toHaveBeenCalledTimes(1);
  const plan = started(onStart);
  // A seed at the level when it has one (never the sample); otherwise a scenario written at the level.
  if (content.seeds(level).length > 0) {
    expect(plan.source).toBe('seed');
    expect(content.scenario((plan as Extract<Plan, { source: 'seed' }>).scenarioId).sample).toBeUndefined();
  } else expect(plan).toMatchObject({ source: 'generate', level });
});

test('a level with no seeds of its own writes at its own level, and no line says the scenarios carry extra guidance', async () => {
  expect(content.seeds('supported')).toHaveLength(0);
  await store.saveSettings({ level: 'supported' });
  const { onStart } = renderHome();
  await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(started(onStart)).toMatchObject({ source: 'generate', level: 'supported' });
  expect(screen.queryByText(FALLBACK_LINE)).toBeNull();
});

test('offeredSeeds searches toward more support first, then less', () => {
  const only = (level: 'guided' | 'supported' | 'independent') => ({
    ...content,
    seeds: (l: string) => (l === level ? [seed] : []),
  });
  expect(offeredSeeds(only('guided'), 'independent')).toEqual({ seeds: [seed], fallback: true });
  expect(offeredSeeds(only('supported'), 'independent')).toEqual({ seeds: [seed], fallback: true });
  expect(offeredSeeds(only('independent'), 'guided')).toEqual({ seeds: [seed], fallback: true });
  const both = { ...content, seeds: (l: string) => (l === 'guided' ? [seed] : l === 'independent' ? [{ ...seed, id: 'ind' }] : []) };
  expect(offeredSeeds(both, 'supported').seeds[0].id).toBe(seed.id);
  expect(offeredSeeds(content, 'guided')).toEqual({ seeds: content.seeds('guided'), fallback: false });
});

test('with no scenarios offered at all, Home never claims the learner has finished them', async () => {
  const empty = { ...content, seeds: () => [] };
  renderHome({ catalog: catalogOf(empty) });
  await screen.findByRole('heading', { name: 'What would you like to work on?' });
  expect(screen.queryByText("You've finished the scenarios for your level in this build.")).toBeNull();
});

const DRAFTS = 'The scenarios in this build are drafts that an expert has not yet reviewed.';

test('while content is not all reviewed, Home says the scenarios are drafts', async () => {
  renderHome();
  expect(await screen.findByText(DRAFTS)).toBeInTheDocument();
});

test('with all content reviewed, Home does not call the scenarios drafts', async () => {
  renderHome({ catalog: catalogOf({ ...content, allReviewed: () => true }) });
  await screen.findByRole('button', { name: 'Give me a scenario' });
  expect(screen.queryByText(DRAFTS)).toBeNull();
});

test('the later-build line is not faded below its contrast: no ancestor dims it', async () => {
  renderHome();
  let el: HTMLElement | null = await screen.findByText('In a later build');
  for (; el; el = el.parentElement) expect(el.className).not.toMatch(/(^|\s)opacity-\d+/);
});

test('a saved session whose scenario no longer exists offers no Pick up, and the doors work', async () => {
  const stale = { ...startSession(seed, 'guided', 5, 'stale'), scenarioId: 'retired-scenario' };
  await store.saveSession(stale);
  const { onStart, onResume } = renderHome();
  await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(screen.queryByRole('button', { name: /Pick up where you left off/ })).toBeNull();
  expect(onStart).toHaveBeenCalledWith(seedPlan(seed.id));
  expect(onResume).not.toHaveBeenCalled();
});

test('Home says scenarios lean on United States practice', async () => {
  renderHome();
  await screen.findByRole('button', { name: 'Give me a scenario' });
  const line = screen.getByText('Scenarios lean on United States practice.');
  // Under the doors.
  const doors = screen.getByRole('button', { name: 'Give me a scenario' }).closest('.grid')!;
  expect(doors.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

describe('the look-alike', () => {
  const HEADING = 'A look-alike is ready';
  const line = (habit: string) => `A case that calls on ${habit}, where the usual answer may not hold.`;

  test('Home’s look-alike line', () => {
    expect(lookAlikeLine('Zq made-up habit')).toBe('A case that calls on Zq made-up habit, where the usual answer may not hold.');
    // It no longer says the case is different: the button may give the same deal with one fact turned.
    expect(lookAlikeLine('x')).not.toMatch(/different/i);
  });
  const at = (habit: string, state: HabitRecord['state'], t: number): HabitRecord => ({ ...record(habit, state), evidence: [{ ...record(habit, state).evidence[0], at: t }] });

  test('the look-alike is offered only when a habit is practiced once, and names that habit', async () => {
    // Practiced once: offered, naming the habit; pressing it passes up a plan anchored on it.
    await store.saveHabits([at('why-now', 'practised', 1), at('who-else-is-affected', 'repeated', 2), at('offer-a-yes-if', 'met', 3)]);
    const { onStart } = renderHome();
    expect(await screen.findByRole('heading', { name: HEADING })).toBeInTheDocument();
    expect(screen.getByText(line(content.habit('why-now').name))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try the look-alike' }));
    const plan = started(onStart);
    expect(plan.source).toBe('generate');
    expect(plan.targets.find((t) => t.reason === REASON.again)?.habit).toBe('why-now');
    cleanup();

    // Repeated or only met: nothing practiced once, so no look-alike.
    await store.saveHabits([at('why-now', 'repeated', 1), at('offer-a-yes-if', 'met', 3)]);
    renderHome();
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByRole('heading', { name: HEADING })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try the look-alike' })).toBeNull();
    cleanup();

    // With no provider ready, it is not offered either.
    await store.saveHabits([at('why-now', 'practised', 1)]);
    renderHome({ needsProvider: true, onChooseProvider: () => {} });
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByRole('heading', { name: HEADING })).toBeNull();
  });

  test('while the look-alike card shows, "Give me a scenario" passes over the habit practiced once (finding (h))', async () => {
    // Every seed at the level finished, so the door gives a written plan; why-now practiced once, so the card shows.
    for (const [i, s] of content.seeds('guided').entries()) {
      const done: SessionState = { ...startSession(seed, 'guided', i + 1, `done-${i}`), scenarioId: s.id, stage: 'done', updatedAt: i + 1 };
      await store.saveSession(done);
    }
    await store.saveHabits([at('why-now', 'practised', 1)]);
    for (let k = 0; k < 5; k++) {
      const { onStart } = renderHome();
      expect(await screen.findByRole('heading', { name: HEADING })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Give me a scenario' }));
      const plan = started(onStart) as GeneratePlan;
      expect(plan.source).toBe('generate');
      expect(plan.anchor).not.toBe('why-now');
      expect(plan.targets.some((t) => t.reason === REASON.again)).toBe(false);
      cleanup();
    }
  });

  test('a look-alike that is a reviewed scenario names the habit it is for, not another practiced habit in it', async () => {
    // Two habits of the seed practiced once; offer-a-yes-if has the older evidence, so it is the one owed a second case.
    await store.saveHabits([at('why-now', 'practised', 2), at('offer-a-yes-if', 'practised', 1)]);
    const pair = { ...seed, id: 'pair', kind: 'contrast_pair' as const };
    const catalog = catalogOf({ ...content, seeds: (l: string) => (l === 'guided' ? [pair] : []) });
    const { onStart } = renderHome({ catalog });
    expect(await screen.findByText(line(content.habit('offer-a-yes-if').name))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try the look-alike' }));
    expect(onStart).toHaveBeenCalledWith(seedPlan('pair'));
  });
});

test('Home shows habit names from the catalog without loading a card', async () => {
  await store.saveHabits([record('why-now', 'practised'), record('offer-a-yes-if', 'met'), record('retired-habit', 'met')]);
  const { catalog, fetched } = catalogFromRaw(rawTestContent());
  renderHome({ catalog });
  const practiced = await screen.findByRole('list', { name: "Habits you've practiced" });
  expect(within(practiced).getAllByRole('listitem').map((li) => li.textContent)).toEqual([content.habit('why-now').name]);
  const met = screen.getByRole('list', { name: "Habits you've met" });
  // A record whose card this build no longer has shows its id, as before.
  expect(within(met).getAllByRole('listitem').map((li) => li.textContent)).toEqual([content.habit('offer-a-yes-if').name, 'retired-habit']);
  expect(fetched).toEqual([]);
});

describe('an unfinished session on a stored scenario', () => {
  test('offers Pick up with the stored scenario\'s title, loading no card', async () => {
    const g = { ...writtenScenario(), title: 'Northwind wants the breach cap gone' };
    await store.saveScenario(g);
    await store.saveSession(startSession(g, 'guided', 5, 'gen'));
    const { catalog, fetched } = catalogFromRaw(rawTestContent());
    const { onResume } = renderHome({ catalog });
    const pick = await screen.findByRole('button', { name: /Pick up where you left off/ });
    expect(pick).toHaveTextContent(g.title);
    await userEvent.click(pick);
    expect(onResume).toHaveBeenCalledWith('gen');
    expect(fetched).toEqual([]);
  });

  test('a written scenario stored before a card it names was marked sample-only still titles on Home and still resumes', async () => {
    const g = { ...writtenScenario(), title: 'Northwind wants the breach cap gone' };
    const raw = sampleOnlyRaw();
    // The card its first point names is marked in this test's own copy of the content.
    const { catalog, fetched } = catalogFromRaw(raw);
    expect(catalog.sampleOnly(g.points[0].habit)).toBe(true);
    await store.saveScenario(g);
    await store.saveSession(startSession(g, 'guided', 5, 'gen'));
    const { onResume } = renderHome({ catalog });
    const pick = await screen.findByRole('button', { name: /Pick up where you left off/ });
    expect(pick).toHaveTextContent(g.title);
    await userEvent.click(pick);
    expect(onResume).toHaveBeenCalledWith('gen');
    expect(fetched).toEqual([]);
  });

  test('a stored scenario that no longer passes the checks is not offered', async () => {
    const bad = writtenScenario('g-bad');
    bad.points[0] = { ...bad.points[0], target: 'no-such-criterion' };
    await store.saveScenario(bad);
    await store.saveSession(startSession(bad, 'guided', 5, 'bad'));
    const { onStart, onResume } = renderHome();
    await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
    expect(screen.queryByRole('button', { name: /Pick up where you left off/ })).toBeNull();
    expect(onStart).toHaveBeenCalledWith(seedPlan(seed.id));
    expect(onResume).not.toHaveBeenCalled();
  });

  test.each([
    [
      'a habit card the catalog no longer has at all',
      (w: Scenario) => {
        w.points[1] = { ...w.points[1], habit: 'a-habit-card-that-was-retired' };
      },
    ],
    [
      'a card that lost the criterion it targets',
      (w: Scenario) => {
        w.points[0] = { ...w.points[0], target: 'no-such-criterion' };
      },
    ],
  ])('when the newest unfinished session is on a stored scenario naming %s, Home offers the next one that can be titled', async (_what, break_) => {
    const bad = writtenScenario('g-bad');
    break_(bad);
    expect(catalogOf(content).check(bad)).not.toEqual([]);
    await store.saveScenario(bad);
    // The older one is the seed scenario part-way through: at Analyze, with one point done.
    let part = openPoint(toAnalyse(startSession(seed, 'guided', 5, 'older'), 6), content, 7);
    part = nextPoint(pressHelp(part, content, 'show', 8), content, 9);
    expect(part.stage).toBe('analyse');
    await store.saveSession({ ...part, updatedAt: 10 });
    await store.saveSession(startSession(bad, 'guided', 20, 'newest-bad'));
    const { onResume } = renderHome();
    const pick = await screen.findByRole('button', { name: /Pick up where you left off/ });
    expect(pick).toHaveTextContent(seed.title);
    await userEvent.click(pick);
    expect(onResume).toHaveBeenCalledWith('older');
  });

  test('when no unfinished session can be titled, Home offers no Pick up', async () => {
    const bad = writtenScenario('g-bad');
    bad.points[0] = { ...bad.points[0], target: 'no-such-criterion' };
    await store.saveScenario(bad);
    await store.saveSession(startSession(bad, 'guided', 9, 'newest-bad'));
    const gone = { ...startSession(seed, 'guided', 5, 'gone'), scenarioId: 'retired-scenario' };
    await store.saveSession(gone);
    renderHome();
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByRole('button', { name: /Pick up where you left off/ })).toBeNull();
  });

  test.each([
    ['absent', async () => {}],
    ['of another source', async () => void (await store.saveScenario({ ...writtenScenario(), source: 'seed', generator_model: undefined } as { id: string }))],
    ['unreadable', async () => void (await store.saveScenario({ id: 'g-test-1', title: 'Half a scenario' } as { id: string }))],
  ])('a stored scenario that is %s is not offered', async (_what, put) => {
    await put();
    await store.saveSession(startSession(writtenScenario(), 'guided', 5, 'gen'));
    renderHome();
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByRole('button', { name: /Pick up where you left off/ })).toBeNull();
  });
});

test('Bring my own opens the paste screen when a provider is ready and a door is given', async () => {
  const onBringOwn = vi.fn();
  renderHome({ onBringOwn });
  await userEvent.click(await screen.findByRole('button', { name: 'Bring my own' }));
  expect(onBringOwn).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('In a later build')).toBeNull();
});

test('with no provider ready, Bring my own is closed and says what is needed', async () => {
  const onBringOwn = vi.fn();
  renderHome({ onBringOwn, needsProvider: true, onChooseProvider: vi.fn() });
  expect(await screen.findByRole('button', { name: 'Bring my own' })).toBeDisabled();
  expect(screen.getByText('Choose what powers the mentor to bring your own.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Bring my own' }));
  expect(onBringOwn).not.toHaveBeenCalled();
});

describe('Your own scenarios', () => {
  const ownOf = (id: string, title: string): Scenario => ({ ...ownScenario(), id, title });
  const ownList = () => screen.getByRole('list', { name: 'Your own scenarios' });
  const rows = () => within(ownList()).getAllByRole('listitem');
  const DELETE_LINE = 'This removes the scenario, its sessions and the words you wrote in them from this browser. It cannot be undone.';

  async function withOwn(...titles: string[]) {
    for (const [i, t] of titles.entries()) await store.saveScenario(ownOf(`own-${i}`, t));
    await store.saveScenario(writtenScenario());
    const props = renderHome();
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    return { ...props, user: userEvent.setup() };
  }

  test('Home lists the learner\'s own scenarios by title, each with Delete; a written or bundled one has none', async () => {
    await withOwn('A customer wants out early', 'A reseller wants money back');
    expect(rows().map((r) => within(r).getByText(/wants/).textContent)).toEqual(['A customer wants out early', 'A reseller wants money back']);
    expect(within(ownList()).getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
    expect(screen.queryByText(writtenScenario().title)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
  });

  test('with no own scenario the section is not shown', async () => {
    renderHome();
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByRole('heading', { name: 'Your own scenarios' })).toBeNull();
  });

  test('Delete shows its sentence in place, with focus on Keep it; Keep it and Escape go back to that row\'s Delete and delete nothing', async () => {
    const { user } = await withOwn('First', 'Second');
    const second = within(rows()[1]).getByRole('button', { name: 'Delete' });
    await user.click(second);
    expect(within(rows()[1]).getByText(DELETE_LINE)).toBeInTheDocument();
    expect(within(rows()[1]).getByRole('button', { name: 'Delete this scenario' })).toBeInTheDocument();
    expect(within(rows()[1]).getByRole('button', { name: 'Keep it' })).toHaveFocus();
    // A screen reader hears why, on either control of the second step (R4).
    expect(within(rows()[1]).getByRole('button', { name: 'Keep it' })).toHaveAccessibleDescription(DELETE_LINE);
    expect(within(rows()[1]).getByRole('button', { name: 'Delete this scenario' })).toHaveAccessibleDescription(DELETE_LINE);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.keyboard('{Escape}');
    expect(screen.queryByText(DELETE_LINE)).toBeNull();
    expect(within(rows()[1]).getByRole('button', { name: 'Delete' })).toHaveFocus();
    await user.click(within(rows()[1]).getByRole('button', { name: 'Delete' }));
    await user.click(within(rows()[1]).getByRole('button', { name: 'Keep it' }));
    expect(within(rows()[1]).getByRole('button', { name: 'Delete' })).toHaveFocus();
    expect(await store.allScenarios()).toHaveLength(3);
  });

  test('deleting an own scenario removes it, its sessions and the quoted words, and leaves the outcomes; focus goes to the next row, then the heading, then Home\'s heading', async () => {
    const { user } = await withOwn('First', 'Second', 'Third');
    const session = { ...startSession(ownOf('own-0', 'First'), 'guided', 1, 'own-sess'), stage: 'analyse' as const, updatedAt: 9 };
    await store.saveSession(session);
    const kept: HabitRecord = { habit: 'why-now', state: 'practised', evidence: [{ sessionId: 'own-sess', scenarioId: 'own-0', at: 1, outcome: 'unaided', help: [], quote: 'My words.' }] };
    await store.saveHabits([kept]);
    cleanup();
    renderHome();
    expect(await screen.findByText('Pick up where you left off')).toBeInTheDocument();

    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }));
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete this scenario' }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(within(rows()[0]).getByRole('button', { name: 'Delete' })).toHaveFocus();
    expect(screen.queryByText('First')).toBeNull();
    expect(screen.queryByText('Pick up where you left off')).toBeNull();
    expect(await store.getScenario('own-0')).toBeUndefined();
    expect(await store.getSession('own-sess')).toBeUndefined();
    const [h] = await store.getHabits<HabitRecord>();
    expect(h).toEqual({ habit: 'why-now', state: 'practised', evidence: [{ sessionId: 'own-sess', scenarioId: 'own-0', at: 1, outcome: 'unaided', help: [], quote: '' }] });

    // The last row: none after it, so the section's heading.
    await user.click(within(rows()[1]).getByRole('button', { name: 'Delete' }));
    await user.click(within(rows()[1]).getByRole('button', { name: 'Delete this scenario' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.getByRole('heading', { name: 'Your own scenarios' })).toHaveFocus();

    // None left: the section goes, and Home's heading.
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }));
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete this scenario' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Your own scenarios' })).toBeNull());
    expect(screen.getByRole('heading', { name: 'What would you like to work on?' })).toHaveFocus();
    expect(await store.allScenarios()).toEqual([writtenScenario()]);
  });

  test('a delete that fails changes nothing and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { user } = await withOwn('First');
    vi.spyOn(store, 'deleteScenario').mockRejectedValueOnce(new Error('locked'));
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }));
    await user.click(within(rows()[0]).getByRole('button', { name: 'Delete this scenario' }));
    expect(await screen.findByText('The scenario could not be deleted. Nothing was removed.')).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByRole('button', { name: 'Keep it' })).toHaveFocus();
    warn.mockRestore();
  });
});

// ---- Task 24: a written scenario stored on this device, held for a look-alike (sessionContent.heldForLookAlike) ----

describe('a look-alike built on a written scenario stored on this device', () => {
  /** The earlier situation: under it the orchard statement of why-now ("do less", leverage ours_weak) is one fact away. */
  const EARLIER: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'ongoing', watching: 'unwatched' };
  const ORCHARD_FLIP = { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const;
  const LOOK_ALIKE = 'Try the look-alike';
  /** Written in a context, as this app now writes one: with its plan's industry and deal type, which a look-alike with one fact turned keeps. */
  const written = (id = 'g-earlier', over: Partial<Scenario> = {}): Scenario => ({ ...writtenScenario(id), context: { ...EARLIER }, industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain', ...over });
  /** The habit practiced once, in full, on the scenario: the look-alike's anchor. */
  const practisedOn = (habit: string, scenarioId: string, at = 1): HabitRecord => ({
    habit, state: 'practised', evidence: [{ sessionId: `s-${scenarioId}`, scenarioId, at, outcome: 'unaided', help: [], quote: '' }],
  });
  /** Math.random as a seeded sequence, counting its calls from now. */
  function drawsFrom(seed: number) {
    const r = seeded(seed);
    const counted = { calls: 0 };
    vi.spyOn(Math, 'random').mockImplementation(() => (counted.calls++, r()));
    return counted;
  }
  afterEach(() => vi.restoreAllMocks());
  /** A fresh store for one case of a loop. */
  async function freshHomeStore(): Promise<Store> {
    vi.stubGlobal('indexedDB', new IDBFactory());
    store = await openStore();
    return store;
  }
  /** Sessions finished on these scenarios, oldest first, as Home reads them. */
  async function finishedOn(ids: string[]) {
    for (const [i, id] of ids.entries()) {
      const done: SessionState = { ...startSession(seed, 'guided', i + 1, `done-${i}`), scenarioId: id, stage: 'done', updatedAt: i + 1 };
      await store.saveSession(done);
    }
  }
  /** Home rendered and its look-alike pressed: the plan it passed up, or null when it offers none. */
  async function lookAlikePlan(over: Partial<Parameters<typeof Home>[0]> = {}): Promise<Plan | null> {
    const { onStart } = renderHome(over);
    await screen.findByRole('button', { name: 'Give me a scenario' });
    const button = screen.queryByRole('button', { name: LOOK_ALIKE });
    if (!button) return null;
    await userEvent.click(button);
    return started(onStart);
  }

  test("after a written session on a habit practiced once, the look-alike's plan names that scenario and carries a flip", async () => {
    let plans = 0;
    let flipped = 0;
    for (const level of ['guided', 'supported', 'independent'] as const) {
      for (let s = 0; s < 6; s++) {
        cleanup();
        await freshHomeStore();
        await store.saveSettings({ level });
        await store.saveScenario(written());
        await store.saveHabits([practisedOn('why-now', 'g-earlier')]);
        await finishedOn(['g-earlier']);
        drawsFrom(40 + s);
        const plan = (await lookAlikePlan()) as GeneratePlan;
        plans++;
        expect(plan, `${level} ${s}`).toMatchObject({ source: 'generate', kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now' });
        expect(plan.flip, `${level} ${s}`).toEqual(ORCHARD_FLIP);
        if (plan.flip) flipped++;
        // The earlier situation with that one fact turned, and the anchor the "do less" point the flip makes true, first.
        expect(plan.context).toEqual({ ...EARLIER, leverage: 'ours_weak' });
        expect(plan.targets[0]).toMatchObject({ habit: 'why-now', depth: { level: 'concede', statement: 'zq42orchard' } });
        // The offer on screen names that habit, as it does today.
        expect(screen.getByText(`A case that calls on ${content.habit('why-now').name}, where the usual answer may not hold.`)).toBeInTheDocument();
      }
    }
    // Measured, so that a test named for a flip does not pass on plans without one.
    expect([plans, flipped]).toEqual([18, 18]);
    // The third session of a learner who has not met a "do less" point (the forced first contrast): the look-alike is that contrast
    // with the flip. Give me a scenario, while the card offers it, passes over the habit practiced once (finding (h)), so it is not.
    cleanup();
    await freshHomeStore();
    await store.saveSettings({ level: 'supported' });
    await store.saveScenario(written());
    await store.saveHabits([practisedOn('why-now', 'g-earlier')]);
    await finishedOn(['friday-signature', 'g-earlier']);
    expect(await lookAlikePlan()).toMatchObject({ source: 'generate', contrastWith: 'g-earlier', flip: ORCHARD_FLIP });
    cleanup();
    const { onStart } = renderHome();
    await screen.findByRole('button', { name: LOOK_ALIKE });
    await userEvent.click(screen.getByRole('button', { name: 'Give me a scenario' }));
    const door = started(onStart) as GeneratePlan;
    expect(door.source).toBe('generate');
    expect(door.anchor).not.toBe('why-now');
    expect(door.contrastWith ?? null).toBeNull();
  });

  test('a card owed to a repeated habit after a "do less" session leaves the habits practiced once to the door (review 2, M-3)', async () => {
    // The earlier written session made why-now a "do less" point (leverage ours_weak), so its look-alike is owed though it is
    // repeated; offer-a-yes-if is practiced once.
    const e = depthEntriesOf(content.depth(), 'why-now').find((x) => x.id.endsWith('zq42orchard'))!;
    const depth = depthBlockOf({ level: kindOf(e)!, statement: e.id, tags: [...e.tags], call: e.call, detail: e.detail, placed: e.placed }, content.depthProse!(e.id)!);
    const base = written('g-earlier', { context: { ...EARLIER, leverage: 'ours_weak' } });
    await store.saveSettings({ level: 'supported' });
    const earlier: Scenario = { ...base, points: base.points.map((p) => (p.habit === 'why-now' ? { ...p, depth } : p)) };
    await store.saveScenario(earlier);
    const habits: HabitRecord[] = [
      { habit: 'offer-a-yes-if', state: 'practised', evidence: [{ sessionId: 's-other', scenarioId: 'friday-signature', at: 1, outcome: 'unaided', help: [], quote: '' }] },
      { habit: 'why-now', state: 'repeated', evidence: [
        { sessionId: 'a', scenarioId: 'uptime-promise', at: 3, outcome: 'unaided', help: [], quote: '' },
        { sessionId: 's-earlier', scenarioId: 'g-earlier', at: 10, outcome: 'unaided', help: [], quote: '', depth: 'concede', call: true },
      ] },
    ];
    await store.saveHabits(habits);
    await finishedOn(['friday-signature', 'g-earlier']);
    for (let s = 0; s < 4; s++) {
      cleanup();
      drawsFrom(80 + s);
      const { onStart } = renderHome();
      expect(await screen.findByText(lookAlikeLine(content.habit('why-now').name))).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Give me a scenario' }));
      expect((started(onStart) as GeneratePlan).anchor, String(s)).toBe('offer-a-yes-if');
    }
  });

  test('a stored scenario written before contexts existed gives the contrast pair made before', async () => {
    // The recorded cases of contrast-before-flip.json, with the earlier scenario kept in the store instead of in the content.
    const recorded = contrastBefore as unknown as Record<string, { plan: Plan | null; calls: number }>;
    // Task 29 chooses a "do less" point's statement by kind first, so on why-now (his concede and go ahead, a model's "lightly")
    // four recorded points rest on another of its statements, and their context follows it: everything else, and every rng call,
    // is as recorded.
    // The lenses are read apart (Task 53): a "do less" point is never given the angle about how far, so its lens may differ from the recorded one.
    // Task 63: the "do less" point's place is drawn last, one call more, so each plan is read apart from that place (`unplaced`).
    const restOf = (p: Plan | null) => JSON.parse(JSON.stringify(p && p.source === 'generate' ? { ...unplaced(p), context: undefined, lenses: undefined, targets: unplaced(p).targets.map(({ depth: _d, ask: _a, ...t }) => t) } : p));
    const moved: string[] = [];
    const decoyMoved: string[] = [];
    const asRecorded = (name: string, plan: Plan | null) => {
      const want = recorded[name].plan;
      // Finding (k), A+B: the neutral question's decoy is read apart. Where asked, it is on the first point pressed in full where
      // decoyFits holds; where the recorded one was on a point that does not fit, it has moved or gone (listed below).
      if (plan?.source === 'generate') {
        const asked = (p: GeneratePlan) => p.targets.find((t) => t.ask !== undefined)?.habit ?? null;
        const fitting = plan.targets.find((t) => t.depth === undefined && decoyFits(depthEntriesOf(content.depth(), t.habit), plan.context!));
        const rec = want as GeneratePlan;
        // `fitting` reads no flip: these plans have none (review M3).
        expect(plan.flip, name).toBeUndefined();
        if (asked(plan) !== null) expect(asked(plan), name).toBe(fitting?.habit);
        // The draw is the same: where the recorded plan asked it and a point fits, it is asked there; where it did not move, its
        // basis is as recorded (review I2, M3).
        if (asked(rec) !== null && fitting !== undefined) expect(asked(plan), name).toBe(fitting.habit);
        if (asked(rec) === null) expect(asked(plan), name).toBeNull();
        if (asked(plan) !== null && asked(plan) === asked(rec)) {
          expect(plan.targets.find((t) => t.ask)!.ask, name).toEqual(rec.targets.find((t) => t.ask)!.ask);
        }
        if (asked(plan) !== asked(want as GeneratePlan)) {
          decoyMoved.push(name);
          expect(asked(rec), name).not.toBeNull();
          expect(decoyFits(depthEntriesOf(content.depth(), asked(want as GeneratePlan)!), plan.context!), name).toBe(false);
        }
      }
      if (plan?.source === 'generate') {
        const was = (want as GeneratePlan).lenses;
        expect(plan.lenses, name).toHaveLength(plan.targets.length);
        plan.targets.forEach((t, i) => {
          // Every lens is as recorded, but a "do less" point's that was "how far": that one is another angle no other point has.
          if (t.depth !== undefined && was[i] === 'depth') {
            expect(plan.lenses[i], name).not.toBe('depth');
            expect(plan.lenses.filter((l) => l === plan.lenses[i]), name).toHaveLength(1);
          } else expect(plan.lenses[i], name).toBe(was[i]);
        });
      }
      const noAsk = (p: unknown) => {
        const x = JSON.parse(JSON.stringify(unplaced(p)));
        return x && Array.isArray(x.targets) ? { ...x, targets: x.targets.map(({ ask: _a, ...t }: { ask?: unknown }) => t) } : x;
      };
      const unlensed = (p: unknown) => JSON.stringify({ ...noAsk(p), lenses: undefined });
      if (unlensed(plan) === unlensed(want)) return;
      moved.push(name);
      expect(restOf(plan), name).toEqual(restOf(want));
      const was = (want as GeneratePlan).targets.filter((t) => t.depth !== undefined).map((t) => t.habit);
      const now = (plan as GeneratePlan).targets.filter((t) => t.depth !== undefined);
      expect(now.map((t) => t.habit), name).toEqual(was);
      for (const t of now) {
        const e = usable(depthEntriesOf(content.depth(), t.habit)).find((x) => x.id === t.depth!.statement)!;
        expect(e, name).toBeDefined();
        expect(e.tags.every((g) => (plan as GeneratePlan).context![g.dimension] === g.pole), name).toBe(true);
      }
    };
    let generated = 0;
    const skipped: string[] = [];
    let otherThanRecorded = 0;
    for (const c of contrastCases()) {
      cleanup();
      await freshHomeStore();
      await store.saveSettings({ level: c.level });
      // Kept as this app writes one (no press, no sample), and with no context: the recorded earlier scenario as stored.
      const earlier = writtenScenario(EARLIER_ID);
      expect(earlier.context).toBeUndefined();
      expect(earlier.points.map((p) => [p.habit, p.target, p.depth])).toEqual(earlierWithoutContext(content).points.map((p) => [p.habit, p.target, p.depth]));
      await store.saveScenario(earlier);
      await store.saveHabits(contrastHistory(content, c.habit));
      await finishedOn(c.finished);
      if (c.fn === 'lookAlike') {
        const draws = drawsFrom(c.seed);
        const plan = await lookAlikePlan();
        if (plan === null) continue;
        asRecorded(c.name, plan);
        if (plan.source === 'generate') {
          generated++;
          expect(plan.flip, c.name).toBeUndefined();
          expect(draws.calls, c.name).toBe(recorded[c.name].calls + placeCalls(plan));
        }
      } else {
        const { onStart } = renderHome();
        const door = await screen.findByRole('button', { name: 'Give me a scenario' });
        const cardShows = screen.queryByRole('button', { name: 'Try the look-alike' }) !== null;
        const draws = drawsFrom(c.seed);
        await userEvent.click(door);
        const plan = started(onStart);
        if (plan.source === 'generate') generated++;
        if (cardShows) {
          // Finding (h): while the look-alike card shows, the door passes over the habit practiced once. Its plan is the picker's with
          // that class skipped, on the same draws; the recorded plan (the anchor's, from the door before) is the picker test's.
          skipped.push(c.name);
          const r = seeded(c.seed);
          const want = pickNext({ content: contrastContent(), level: c.level, habits: contrastHistory(content, c.habit), finished: c.finished, rng: r, skipAgain: true });
          expect(plan, c.name).toEqual(want);
          expect(plan.source === 'generate' ? plan.anchor : null, c.name).not.toBe(c.habit);
          if (JSON.stringify(unplaced(plan)) !== JSON.stringify(unplaced(recorded[c.name].plan))) otherThanRecorded++;
          continue;
        }
        asRecorded(c.name, plan);
        expect(draws.calls, c.name).toBe(recorded[c.name].calls + placeCalls(plan));
      }
    }
    expect(generated).toBeGreaterThan(25);
    expect(moved).toEqual(['look-alike 0', 'look-alike 9', 'look-alike 11']);
    // The card shows on every door case (the anchor is practiced once on the earlier scenario), so the door passes over it on each.
    expect(skipped).toEqual(contrastCases().filter((c) => c.fn === 'next').map((c) => c.name));
    expect(otherThanRecorded).toBeGreaterThan(0);
    // The door cases are read above, so only the look-alike's decoys are compared here; the picker test lists the door's.
    expect(decoyMoved).toEqual(['look-alike 3', 'look-alike 4', 'look-alike 7', 'look-alike 8', 'look-alike 14', 'look-alike 16']);
  });

  test('an own scenario stored on the device is never held for the picker on Home', async () => {
    const own = ownScenario('supported');
    expect(await heldForLookAlike(store, catalogOf(content))).toEqual([]);
    await store.saveSettings({ level: 'supported' });
    await store.saveScenario(own);
    await store.saveHabits([practisedOn('why-now', own.id)]);
    expect(await heldForLookAlike(store, catalogOf(content))).toEqual([]);
    for (let s = 0; s < 6; s++) {
      cleanup();
      drawsFrom(60 + s);
      const plan = (await lookAlikePlan()) as GeneratePlan;
      expect(plan.contrastWith, `${s}`).toBeNull();
      expect(plan.flip).toBeUndefined();
      cleanup();
      drawsFrom(60 + s);
      const { onStart } = renderHome();
      await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
      expect((started(onStart) as GeneratePlan).contrastWith).toBeNull();
    }
  });

  test('a stored scenario whose cards have changed is not held', async () => {
    const raw = rawTestContent();
    // The same cards, with why-now's criterion renamed since the scenario was written: its point names a target the card lacks.
    const changed = structuredClone(raw);
    const card = changed.cards.find((c) => (c as { id?: string }).id === 'why-now') as { criteria: { id: string }[] };
    const was = written().points.find((p) => p.habit === 'why-now')!.target;
    card.criteria = card.criteria.map((c) => (c.id === was ? { ...c, id: `${c.id}-renamed` } : c));
    // The build's own scenarios move with its cards; the one kept on the device does not.
    for (const s of changed.scenarios as { points: { habit: string; target: string }[] }[]) {
      for (const p of s.points) if (p.habit === 'why-now' && p.target === was) p.target = `${was}-renamed`;
    }
    const { catalog: now } = catalogFromRaw(changed);
    const { catalog: before } = catalogFromRaw(raw);
    await store.saveScenario(written());
    await store.saveHabits([practisedOn('why-now', 'g-earlier')]);
    await store.saveSettings({ level: 'supported' });
    expect((await heldForLookAlike(store, before)).map((s) => s.id)).toEqual(['g-earlier']);
    expect(await heldForLookAlike(store, now)).toEqual([]);
    drawsFrom(5);
    // (A catalog built from raw files carries no depth index here, so the pair has no flip either way.)
    expect(await lookAlikePlan({ catalog: before })).toMatchObject({ kind: 'contrast_pair', contrastWith: 'g-earlier' });
    cleanup();
    drawsFrom(5);
    const plan = (await lookAlikePlan({ catalog: now })) as GeneratePlan;
    expect([plan.kind, plan.contrastWith]).toEqual(['breaks_usual', null]);
  });

  test('a deleted scenario is not held', async () => {
    await store.saveSettings({ level: 'supported' });
    await store.saveScenario(written());
    await store.saveHabits([practisedOn('why-now', 'g-earlier')]);
    drawsFrom(7);
    expect(await lookAlikePlan()).toMatchObject({ contrastWith: 'g-earlier' });
    cleanup();
    await store.deleteScenario('g-earlier');
    // The habit's evidence still names it; the store no longer holds it.
    expect((await store.getHabits<HabitRecord>())[0].evidence[0].scenarioId).toBe('g-earlier');
    expect(await heldForLookAlike(store, catalogOf(content))).toEqual([]);
    drawsFrom(7);
    const plan = (await lookAlikePlan()) as GeneratePlan;
    expect([plan.contrastWith, plan.flip]).toEqual([null, undefined]);
  });

  test('with nothing stored every plan is the plan made before', async () => {
    // The recorded cases of plans-before-less.json (contents with no depth index), through Home with an empty store: the same
    // plan for the same draws, and not one draw more.
    const recorded = before as unknown as Record<string, { plan: Plan | null; calls: number }>;
    const contents = recordedContents();
    let generated = 0;
    const skipped: string[] = [];
    for (const c of recordedCases()) {
      cleanup();
      await freshHomeStore();
      const catalog = catalogOf(contents[c.content]);
      await store.saveSettings({ level: c.level });
      await store.saveHabits(recordedHistory(contents[c.content], c.history));
      await finishedOn(c.finished);
      expect(await store.allScenarios()).toEqual([]);
      const want = recorded[c.name].plan;
      if (c.fn === 'lookAlike') {
        const draws = drawsFrom(c.seed);
        const plan = await lookAlikePlan({ catalog });
        if (plan === null) {
          expect(want?.source ?? null, c.name).not.toBe('generate');
          continue;
        }
        expect(JSON.parse(JSON.stringify(plan)), c.name).toEqual(want);
        if (plan.source === 'generate') {
          generated++;
          expect(draws.calls, c.name).toBe(recorded[c.name].calls);
        }
      } else {
        const { onStart } = renderHome({ catalog });
        const door = await screen.findByRole('button', { name: 'Give me a scenario' });
        const cardShows = screen.queryByRole('button', { name: LOOK_ALIKE }) !== null;
        const draws = drawsFrom(c.seed);
        await userEvent.click(door);
        const plan = vi.mocked(onStart).mock.calls.at(-1)?.[0] ?? null;
        if (cardShows) {
          // Finding (h): while the card shows, the door passes over the habit practiced once, on the same draws.
          skipped.push(c.name);
          const input = { content: contents[c.content], level: c.level, habits: recordedHistory(contents[c.content], c.history), finished: c.finished, rng: seeded(c.seed), skipAgain: true };
          expect(JSON.parse(JSON.stringify(plan)), c.name).toEqual(JSON.parse(JSON.stringify(pickNext(input) ?? null)));
          if (plan?.source === 'generate') generated++;
          continue;
        }
        expect(JSON.parse(JSON.stringify(plan)), c.name).toEqual(want);
        expect(draws.calls, c.name).toBe(recorded[c.name].calls);
        if (plan?.source === 'generate') generated++;
      }
    }
    expect(generated).toBeGreaterThan(40);
    // Measured: the door cases on which the card shows; the other door cases are still the recorded plan.
    expect(skipped.every((n) => n.includes(' next '))).toBe(true);
    expect([skipped.length, recordedCases().filter((c) => c.fn !== 'lookAlike').length]).toEqual([29, 36]);
  });

  test('the rng calls of a plan are those the head comment lists', async () => {
    // A flipped look-alike, at each level, made on Home (the look-alike, as Home loads) and by Give me a scenario (as it is pressed).
    // The head comment of engine/picker.ts: the tie shuffle; no anchor draw for a habit practiced once; the topic, when the content
    // has one; the three of a depth index; one per companion drawn (all of them: the flip gives the anchor its statement); no kind
    // draw for a habit practiced once; the industry and the deal type; the lens shuffle; the context, once (no statement dropped); and the
    // "do less" point's place, last, made though the point is the look-alike's first and keeps its place (Task 63).
    const topics = catalogOf(content).topics().length > 0 ? 1 : 0;
    const expected = (p: GeneratePlan) => 1 + 0 + topics + 3 + (p.targets.length - 1) + 0 + 2 + (LENSES.length - 1) + 1 + 1;
    for (const level of ['guided', 'supported', 'independent'] as const) {
      cleanup();
      await freshHomeStore();
      await store.saveSettings({ level });
      await store.saveScenario(written());
      await store.saveHabits([practisedOn('why-now', 'g-earlier')]);
      const shown = drawsFrom(11);
      const plan = (await lookAlikePlan()) as GeneratePlan;
      expect(plan.flip).toEqual(ORCHARD_FLIP);
      expect(plan.targets.every((t, i) => i === 0 || t.depth === undefined)).toBe(true);
      expect(shown.calls, level).toBe(expected(plan));
      // Give me a scenario no longer makes this plan while the card offers it (finding (h)); the door's draws on that path are the
      // picker's own, compared plan for plan in the recorded tests above.
    }
  });

  test('if the store cannot be read, Home shows and plans what it does with nothing stored', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.saveSettings({ level: 'supported' });
    await store.saveHabits([practisedOn('why-now', 'g-earlier')]);
    drawsFrom(21);
    const { view: emptyView, plan: emptyPlan } = await shownAndPlanned();
    // The same learner with the earlier scenario stored, and a store whose list of scenarios cannot be read.
    cleanup();
    await store.saveScenario(written());
    const failing: Store = { ...store, allScenarios: () => Promise.reject(new Error('idb down')) };
    drawsFrom(21);
    const { view, plan } = await shownAndPlanned({ store: failing });
    expect(view).toBe(emptyView);
    expect(plan).toEqual(emptyPlan);
    expect((plan as GeneratePlan).contrastWith).toBeNull();
    // Read, it is held: the failure is what kept it out.
    cleanup();
    drawsFrom(21);
    expect((await shownAndPlanned()).plan).toMatchObject({ contrastWith: 'g-earlier' });
    warn.mockRestore();

    async function shownAndPlanned(over: Partial<Parameters<typeof Home>[0]> = {}) {
      const { onStart } = renderHome(over);
      await screen.findByRole('button', { name: 'Give me a scenario' });
      const shown = document.body.textContent ?? '';
      await userEvent.click(screen.getByRole('button', { name: LOOK_ALIKE }));
      return { view: shown, plan: started(onStart) };
    }
  });

  test.each(['IndexedDB', 'in-memory'] as const)('Home loads no card to hold a stored scenario, and reads the stored scenarios once (%s store)', async (kind) => {
    if (kind === 'in-memory') {
      // With no IndexedDB, openStore gives the in-memory store, as in a browser that refuses it.
      vi.stubGlobal('indexedDB', undefined);
      store = await openStore();
      expect(store.persistent).toBe(false);
    }
    await store.saveSettings({ level: 'supported' });
    await store.saveScenario(written());
    await store.saveHabits([practisedOn('why-now', 'g-earlier')]);
    const { catalog, fetched } = catalogFromRaw(rawTestContent());
    const read = vi.spyOn(store, 'allScenarios');
    expect(await lookAlikePlan({ catalog })).toMatchObject({ kind: 'contrast_pair', contrastWith: 'g-earlier' });
    expect(fetched).toEqual([]);
    // The store's scenarios are read once for the load: the own list and the held scenarios come from the same read.
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('Open, on an own scenario with a finished session', () => {
  const ownOf = (id: string, title: string): Scenario => ({ ...ownScenario(), id, title });
  const done = (s: Scenario, id: string, updatedAt = 5): SessionState => ({ ...startSession(s, 'guided', 1, id), stage: 'done', updatedAt });
  const rowOf = (title: string) => within(screen.getByRole('list', { name: 'Your own scenarios' })).getByText(title).closest('li') as HTMLElement;

  test('a row with a finished session offers Open, named for it, and one without does not', async () => {
    const finished = ownOf('own-done', 'Finished one');
    const open = ownOf('own-open', 'Unfinished one');
    const none = ownOf('own-none', 'No session yet');
    for (const s of [finished, open, none]) await store.saveScenario(s);
    await store.saveSession(done(finished, 'sess-done'));
    await store.saveSession({ ...startSession(open, 'guided', 1, 'sess-open'), stage: 'analyse' });
    const onOpenOwn = vi.fn();
    renderHome({ onOpenOwn });
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    expect(within(rowOf('Finished one')).getByRole('button', { name: 'Open Finished one' })).toHaveTextContent(/^Open$/);
    expect(within(rowOf('Unfinished one')).queryByRole('button', { name: /^Open/ })).toBeNull();
    expect(within(rowOf('No session yet')).queryByRole('button', { name: /^Open/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Open Finished one' }));
    expect(onOpenOwn).toHaveBeenCalledWith('own-done');
  });

  test('a written or bundled scenario has no Open, even with a finished session on it', async () => {
    const written = writtenScenario();
    await store.saveScenario(written);
    await store.saveSession(done(written, 'sess-written'));
    await store.saveSession(done(seed, 'sess-seed'));
    await store.saveScenario(ownOf('own-x', 'Some own one'));
    renderHome({ onOpenOwn: vi.fn() });
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    expect(screen.queryAllByRole('button', { name: /^Open/ })).toHaveLength(0);
  });

  test('focus given on arrival goes to that row\'s Open, or to the next row\'s Delete; a row that is gone leaves focus on Home\'s heading', async () => {
    const a = ownOf('own-a', 'Alpha');
    const b = ownOf('own-b', 'Beta');
    await store.saveScenario(a);
    await store.saveScenario(b);
    await store.saveSession(done(a, 'sa'));
    await store.saveSession(done(b, 'sb'));
    const view = render(<Home store={store} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} onOpenOwn={vi.fn()} focusOn={{ to: 'open', id: 'own-b' }} />);
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    await waitFor(() => expect(within(rowOf('Beta')).getByRole('button', { name: 'Open Beta' })).toHaveFocus());
    view.unmount();
    render(<Home store={store} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} onOpenOwn={vi.fn()} focusOn={{ to: 'delete', id: 'own-b' }} />);
    await waitFor(() => expect(within(rowOf('Beta')).getByRole('button', { name: 'Delete' })).toHaveFocus());
    cleanup();
    render(<Home store={store} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} onOpenOwn={vi.fn()} focusOn={{ to: 'open', id: 'gone' }} />);
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    expect(screen.getByRole('heading', { name: 'What would you like to work on?' })).toHaveFocus();
  });
});

describe('Continue, on an own scenario with an unfinished session', () => {
  const ownOf = (id: string, title: string): Scenario => ({ ...ownScenario(), id, title });
  const unfinishedOf = (s: Scenario, id: string, updatedAt: number, over: Partial<SessionState> = {}): SessionState => ({
    ...startSession(s, 'guided', 1, id),
    stage: 'analyse',
    updatedAt,
    ...over,
  });
  const doneOf = (s: Scenario, id: string, updatedAt: number): SessionState => ({ ...startSession(s, 'guided', 1, id), stage: 'done', updatedAt });
  const rowOf = (title: string) => within(screen.getByRole('list', { name: 'Your own scenarios' })).getByText(title).closest('li') as HTMLElement;
  const namesIn = (row: HTMLElement) => within(row).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
  const shown = async (props: Partial<Parameters<typeof Home>[0]> = {}) => {
    const rendered = renderHome({ onOpenOwn: vi.fn(), ...props });
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    return rendered;
  };

  test('a row whose session is unfinished offers Continue and no Open', async () => {
    const s = ownOf('own-u', 'Still going');
    await store.saveScenario(s);
    await store.saveSession(unfinishedOf(s, 'sess-u', 5));
    const { onResume } = await shown();
    expect(namesIn(rowOf('Still going'))).toEqual(['Continue Still going', 'Delete']);
    expect(within(rowOf('Still going')).getByRole('button', { name: 'Continue Still going' })).toHaveTextContent(/^Continue$/);
    await userEvent.click(screen.getByRole('button', { name: 'Continue Still going' }));
    expect(onResume).toHaveBeenCalledWith('sess-u');
  });

  test('a row with no session offers neither; a written or bundled scenario with an unfinished session offers no Continue', async () => {
    await store.saveScenario(ownOf('own-n', 'No session'));
    const written = writtenScenario();
    await store.saveScenario(written);
    await store.saveSession(unfinishedOf(written, 'sess-w', 5));
    await store.saveSession(unfinishedOf(seed, 'sess-seed', 6));
    await shown();
    expect(namesIn(rowOf('No session'))).toEqual(['Delete']);
    expect(screen.queryAllByRole('button', { name: /^Continue/ })).toHaveLength(0);
  });

  test('a row with an unfinished session and an older finished one offers Continue, Open and Delete, in that order', async () => {
    const s = ownOf('own-both', 'Both kinds');
    await store.saveScenario(s);
    await store.saveSession(doneOf(s, 'sess-old-done', 2));
    await store.saveSession(unfinishedOf(s, 'sess-new-open', 9));
    const { onResume } = await shown();
    expect(namesIn(rowOf('Both kinds'))).toEqual(['Continue Both kinds', 'Open Both kinds', 'Delete']);
    // Tab order is the same: Continue is reached first.
    const user = userEvent.setup();
    await user.click(screen.getByRole('heading', { name: 'Your own scenarios' }));
    await user.tab();
    expect(screen.getByRole('button', { name: 'Continue Both kinds' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Open Both kinds' })).toHaveFocus();
    await user.tab();
    expect(within(rowOf('Both kinds')).getByRole('button', { name: 'Delete' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Continue Both kinds' }));
    expect(onResume).toHaveBeenCalledWith('sess-new-open');
  });

  test("Continue resumes that row's session, not the one Pick up offers; an older unfinished own session, which Pick up does not offer, can be continued", async () => {
    const older = ownOf('own-older', 'The older one');
    const newer = ownOf('own-newer', 'The newer one');
    await store.saveScenario(older);
    await store.saveScenario(newer);
    await store.saveSession(unfinishedOf(older, 'sess-older', 3));
    await store.saveSession(unfinishedOf(newer, 'sess-newer', 8));
    const { onResume } = await shown();
    // Pick up is what it was: the newest unfinished session, titled.
    const pick = screen.getByRole('button', { name: /Pick up where you left off/ });
    expect(pick).toHaveTextContent('The newer one');
    await userEvent.click(pick);
    expect(onResume).toHaveBeenLastCalledWith('sess-newer');
    // Its own row's Continue is that row's session, for the older one too.
    await userEvent.click(screen.getByRole('button', { name: 'Continue The older one' }));
    expect(onResume).toHaveBeenLastCalledWith('sess-older');
    await userEvent.click(screen.getByRole('button', { name: 'Continue The newer one' }));
    expect(onResume).toHaveBeenLastCalledWith('sess-newer');
  });

  test.each([
    ['the newer is saved last', 10, 20],
    ['the newer is saved first', 20, 10],
  ])('a scenario with two unfinished sessions continues the newest (%s)', async (_n, firstAt, secondAt) => {
    const s = ownOf('own-two', 'Two open');
    await store.saveScenario(s);
    await store.saveSession(unfinishedOf(s, 'sess-a', firstAt));
    await store.saveSession(unfinishedOf(s, 'sess-b', secondAt));
    const { onResume } = await shown();
    await userEvent.click(screen.getByRole('button', { name: 'Continue Two open' }));
    expect(onResume).toHaveBeenCalledWith(firstAt > secondAt ? 'sess-a' : 'sess-b');
  });

  test('a session that cannot be opened offers neither; an older one that can be opened is continued instead; a finished one still has Open', async () => {
    const dead = ownOf('own-dead', 'Cannot open');
    const mixed = ownOf('own-mixed', 'Newest cannot open');
    const withDone = ownOf('own-wd', 'Dead with a finished one');
    for (const s of [dead, mixed, withDone]) await store.saveScenario(s);
    await store.saveSession(unfinishedOf(dead, 'sess-dead', 5, { cannotOpen: true }));
    await store.saveSession(unfinishedOf(mixed, 'sess-mixed-old', 2));
    await store.saveSession(unfinishedOf(mixed, 'sess-mixed-dead', 7, { cannotOpen: true }));
    await store.saveSession(doneOf(withDone, 'sess-wd-done', 1));
    await store.saveSession(unfinishedOf(withDone, 'sess-wd-dead', 4, { cannotOpen: true }));
    const { onResume } = await shown();
    expect(namesIn(rowOf('Cannot open'))).toEqual(['Delete']);
    expect(namesIn(rowOf('Dead with a finished one'))).toEqual(['Open Dead with a finished one', 'Delete']);
    expect(namesIn(rowOf('Newest cannot open'))).toEqual(['Continue Newest cannot open', 'Delete']);
    await userEvent.click(screen.getByRole('button', { name: 'Continue Newest cannot open' }));
    expect(onResume).toHaveBeenCalledWith('sess-mixed-old');
  });

  test('Pick up where you left off is what it was, with an own row beside it', async () => {
    const s = ownOf('own-p', 'Picked up');
    await store.saveScenario(s);
    await store.saveSession(unfinishedOf(s, 'sess-p', 5));
    const { onResume } = await shown();
    const pick = screen.getByRole('button', { name: /Pick up where you left off/ });
    expect(pick).toHaveTextContent('Picked up');
    await userEvent.click(pick);
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onResume).toHaveBeenCalledWith('sess-p');
  });

  test('a resume that fails says so as Pick up does, and Continue is held while it is pending', async () => {
    const s = ownOf('own-f', 'Fails to start');
    await store.saveScenario(s);
    await store.saveSession(unfinishedOf(s, 'sess-f', 5));
    const onResume = vi.fn(async () => false);
    await shown({ onResume });
    await userEvent.click(screen.getByRole('button', { name: 'Continue Fails to start' }));
    expect(await screen.findByText("That scenario couldn't be started. Try again.")).toBeInTheDocument();
    let release!: (ok: boolean) => void;
    onResume.mockImplementationOnce(() => new Promise<boolean>((r) => (release = r)));
    await userEvent.click(screen.getByRole('button', { name: 'Continue Fails to start' }));
    expect(screen.getByRole('button', { name: 'Continue Fails to start' })).toBeDisabled();
    release(true);
  });
});

describe('adjusting the level on Home', () => {
  /** A finished session of the seed, every point closed with `outcome`, finished at `at`. */
  const finishedWith = (id: string, outcome: Outcome, at: number, on: Scenario = seed): SessionState => {
    const s = startSession(on, 'supported', at, id);
    return { ...s, stage: 'done', updatedAt: at, points: s.points.map((p) => ({ ...p, done: true, outcome, help: outcome === 'with_help' ? ['nudge'] : [] })) };
  };
  const heading = () => screen.getByRole('heading', { name: 'What would you like to work on?' });

  test('the raised line shows until Got it, and the level history records each change with its reason', async () => {
    await store.saveSettings({ level: 'supported' });
    await store.saveSession(finishedWith('a', 'shown', 1));
    await store.saveSession(finishedWith('b', 'shown', 2));
    const first = render(<Home store={store} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} />);
    expect(await screen.findByText(RAISED_LINE)).toBeInTheDocument();
    // Applied at once, recorded as a raise not yet seen.
    let s = await store.getSettings();
    expect(s.level).toBe('guided');
    expect(s.levelHistory).toEqual([{ at: expect.any(Number), from: 'supported', to: 'guided', why: 'raised', seen: false }]);
    // Still there when Home opens again before Got it, and the level is raised once only.
    first.unmount();
    renderHome();
    const got = await screen.findByRole('button', { name: 'Got it' });
    expect(got).toHaveAccessibleDescription(RAISED_LINE);
    expect((await store.getSettings()).levelHistory).toHaveLength(1);
    await userEvent.click(got);
    await waitFor(() => expect(screen.queryByText(RAISED_LINE)).toBeNull());
    expect(heading()).toHaveFocus();
    s = await store.getSettings();
    expect(s.levelHistory).toEqual([{ at: expect.any(Number), from: 'supported', to: 'guided', why: 'raised', seen: true }]);
    expect(s.level).toBe('guided');
    cleanup();
    renderHome();
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByText(RAISED_LINE)).toBeNull();
  });

  test('two loads at once raise the level once', async () => {
    await store.saveSettings({ level: 'independent' });
    await store.saveSession(finishedWith('a', 'shown', 1));
    await store.saveSession(finishedWith('b', 'shown', 2));
    render(
      <StrictMode>
        <Home store={store} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} />
        <Home store={store} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} />
      </StrictMode>,
    );
    expect(await screen.findAllByText(RAISED_LINE)).toHaveLength(2);
    const s = await store.getSettings();
    expect(s.level).toBe('supported');
    expect(s.levelHistory).toHaveLength(1);
  });

  test('little help in two sessions running offers less, and only Yes, less help changes the level', async () => {
    await store.saveSession(finishedWith('a', 'unaided', 1));
    await store.saveSession(finishedWith('b', 'with_help', 2));
    renderHome();
    expect(await screen.findByText(OFFER_LESS_LINE)).toBeInTheDocument();
    // Offered, not applied.
    let s = await store.getSettings();
    expect(s.level).toBe('guided');
    expect(s.levelHistory).toEqual([]);
    const yes = screen.getByRole('button', { name: 'Yes, less help' });
    expect(yes).toHaveAccessibleDescription(OFFER_LESS_LINE);
    await userEvent.click(yes);
    await waitFor(() => expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull());
    expect(heading()).toHaveFocus();
    s = await store.getSettings();
    expect(s.level).toBe('supported');
    expect(s.levelHistory).toEqual([{ at: expect.any(Number), from: 'guided', to: 'supported', why: 'accepted_less', seen: true }]);
    // The next scenario is picked at the level chosen.
    cleanup();
    const { onStart } = renderHome();
    await userEvent.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
    expect(started(onStart)).toMatchObject({ level: 'supported' });
  });

  test('a declined offer is not made again until another session finishes', async () => {
    await store.saveSession(finishedWith('a', 'unaided', 1));
    await store.saveSession(finishedWith('b', 'unaided', 2));
    renderHome();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep it as it is' }));
    await waitFor(() => expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull());
    expect(heading()).toHaveFocus();
    let s = await store.getSettings();
    expect(s.level).toBe('guided');
    expect(s.levelHistory).toEqual([]);
    expect(s.lessDeclined).toBe('b');
    cleanup();
    renderHome();
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull();
    cleanup();
    await store.saveSession(finishedWith('c', 'unaided', 3));
    renderHome();
    expect(await screen.findByText(OFFER_LESS_LINE)).toBeInTheDocument();
    s = await store.getSettings();
    expect(s.level).toBe('guided');
  });

  const own = { ...ownScenario(), id: 'own-x', title: 'A situation of mine' } as Scenario;
  const deleteOnHome = async () => {
    const list = await screen.findByRole('list', { name: 'Your own scenarios' });
    await userEvent.click(within(list).getByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete this scenario' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Your own scenarios' })).toBeNull());
  };
  const deleteInView = async () => {
    const onDeleted = vi.fn();
    render(<DeleteOwn scenarioId={own.id} store={store} onDeleted={onDeleted} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete this scenario' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    cleanup();
  };

  test.each([
    ['on Home', deleteOnHome],
    ['in the finished view', deleteInView],
  ])('a declined offer stays declined when the session it was declined at is deleted (%s), until another session finishes', async (_where, del) => {
    await store.saveScenario(own);
    await store.saveSession(finishedWith('a', 'unaided', 1));
    await store.saveSession(finishedWith('b', 'unaided', 2));
    await store.saveSession(finishedWith('c', 'unaided', 3, own));
    renderHome();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep it as it is' }));
    await waitFor(() => expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull());
    expect((await store.getSettings()).lessDeclined).toBe('c');
    if (del === deleteInView) cleanup();
    await del();
    expect(await store.getSession('c')).toBeUndefined();
    // The two that remain needed little help, and neither finished after the decline: no offer.
    expect((await store.getSettings()).lessDeclined).toBe('b');
    expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull();
    cleanup();
    renderHome();
    await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull();
    cleanup();
    await store.saveSession(finishedWith('d', 'unaided', 4));
    renderHome();
    expect(await screen.findByText(OFFER_LESS_LINE)).toBeInTheDocument();
  });

  test('a delete that does not take the declined-at session leaves the decline alone', async () => {
    await store.saveScenario(own);
    await store.saveSession(finishedWith('c', 'unaided', 1, own));
    await store.saveSession(finishedWith('a', 'unaided', 2));
    await store.saveSession(finishedWith('b', 'unaided', 3));
    await store.saveSettings({ lessDeclined: 'b' });
    await deleteInView();
    expect((await store.getSettings()).lessDeclined).toBe('b');
  });

  test('a session finished after the decline still counts when the declined-at session is deleted', async () => {
    await store.saveScenario(own);
    await store.saveSession(finishedWith('a', 'unaided', 1));
    await store.saveSession(finishedWith('b', 'unaided', 2));
    await store.saveSession(finishedWith('c', 'unaided', 3, own));
    await store.saveSettings({ lessDeclined: 'c' });
    await store.saveSession(finishedWith('d', 'unaided', 4));
    await deleteInView();
    expect((await store.getSettings()).lessDeclined).toBe('b');
    renderHome();
    expect(await screen.findByText(OFFER_LESS_LINE)).toBeInTheDocument();
  });

  /** Shown, then an own session that was not, then shown: no raise until the own one is deleted. */
  const raiseHeldByOwn = async () => {
    await store.saveSettings({ level: 'supported' });
    await store.saveScenario(own);
    await store.saveSession(finishedWith('a', 'shown', 1));
    await store.saveSession(finishedWith('c', 'unaided', 2, own));
    await store.saveSession(finishedWith('b', 'shown', 3));
  };
  const raiseIsDue = async () => {
    const s = await store.getSettings();
    expect(adjustment(await store.finishedSessions<SessionState>(), s)).toEqual({ kind: 'raise', to: 'guided' });
    expect(s.level).toBe('supported');
  };

  test('a raise a delete on Home makes possible is not applied by the reload after it, but by Home\'s next load', async () => {
    await raiseHeldByOwn();
    renderHome();
    await deleteOnHome();
    await raiseIsDue();
    expect(screen.queryByText(RAISED_LINE)).toBeNull();
    cleanup();
    renderHome();
    expect(await screen.findByText(RAISED_LINE)).toBeInTheDocument();
    expect((await store.getSettings()).level).toBe('guided');
  });

  test('Home shown after a delete elsewhere applies no raise on that first read, and does on its next', async () => {
    await raiseHeldByOwn();
    await deleteInView();
    const props = { store, catalog: catalogOf(content), onStart: vi.fn(), onResume: vi.fn(), afterDelete: true };
    const { rerender } = render(
      <StrictMode>
        <Home {...props} />
      </StrictMode>,
    );
    await screen.findByRole('button', { name: 'Give me a scenario' });
    await raiseIsDue();
    expect(screen.queryByText(RAISED_LINE)).toBeNull();
    // Something stored since it opened: Home reads again, an ordinary read.
    rerender(
      <StrictMode>
        <Home {...props} reread={1} />
      </StrictMode>,
    );
    expect(await screen.findByText(RAISED_LINE)).toBeInTheDocument();
    expect((await store.getSettings()).level).toBe('guided');
  });

  test('a Yes, less help that could not be saved says so by the offer, which stays for another try', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.saveSession(finishedWith('a', 'unaided', 1));
    await store.saveSession(finishedWith('b', 'unaided', 2));
    const realSave = store.saveSettings.bind(store);
    let failing = true;
    const flaky: typeof store = { ...store, saveSettings: (p) => (failing && 'level' in p ? Promise.reject(new Error('quota')) : realSave(p)) };
    render(<Home store={flaky} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} />);
    const yes = await screen.findByRole('button', { name: 'Yes, less help' });
    await userEvent.click(yes);
    const offer = screen.getByText(OFFER_LESS_LINE).closest('[data-level-change]') as HTMLElement;
    expect(await within(offer).findByRole('alert')).toHaveTextContent(CHOICE_NOT_SAVED);
    expect(CHOICE_NOT_SAVED).toBe('Your choice could not be saved. Try again.');
    // The offer stays, with nothing changed, and Yes is where focus was.
    expect(screen.getByText(OFFER_LESS_LINE)).toBeInTheDocument();
    expect(yes).toBeInTheDocument();
    expect(yes).toHaveFocus();
    let s = await store.getSettings();
    expect(s.level).toBe('guided');
    expect(s.levelHistory).toEqual([]);
    // The second try is saved: the offer and its line go.
    failing = false;
    await userEvent.click(yes);
    await waitFor(() => expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull());
    expect(screen.queryByText(CHOICE_NOT_SAVED)).toBeNull();
    s = await store.getSettings();
    expect(s.level).toBe('supported');
  });

  test('Yes, less help takes one step from the level as it is now, and none when there is none to take', async () => {
    await store.saveSession(finishedWith('a', 'unaided', 1));
    await store.saveSession(finishedWith('b', 'unaided', 2));
    renderHome();
    await screen.findByText(OFFER_LESS_LINE);
    // Changed in another tab after Home loaded.
    await store.saveSettings({ level: 'supported' });
    await userEvent.click(screen.getByRole('button', { name: 'Yes, less help' }));
    await waitFor(() => expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull());
    let s = await store.getSettings();
    expect(s.level).toBe('independent');
    expect(s.levelHistory).toEqual([{ at: expect.any(Number), from: 'supported', to: 'independent', why: 'accepted_less', seen: true }]);
    cleanup();
    await store.saveSettings({ level: 'guided', levelHistory: [] });
    renderHome();
    await screen.findByText(OFFER_LESS_LINE);
    await store.saveSettings({ level: 'independent' });
    await userEvent.click(screen.getByRole('button', { name: 'Yes, less help' }));
    await waitFor(() => expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull());
    s = await store.getSettings();
    expect(s.level).toBe('independent');
    expect(s.levelHistory).toEqual([]);
  });
});
