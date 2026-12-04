// How the mentor was built in the app (M3 Task 10): opened from Welcome and from Home (X31); Back returns where it came from; a
// habit chosen inside it opens the map at that habit, whose Back returns to it. Settings' link is Task 11's. The frozen test
// content only.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { Scenario } from '@/content/schema';
import { TERMS_VERSION } from '@/engine/sample';
import type { SessionState } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { AI_READING_LINE, MAP_HEADING, NOT_MET_YET, PAST_SESSIONS_HEADING, REPLAY_BEFORE_ANY, REPLAY_LEAD } from '@/ui/copy-batch-5';
import { EXPLAINER_HEADING, EXPLAINER_MAP_NO_EVIDENCE, EXPLAINER_SECTION_2, EXPLAINER_SECTION_3, HOW_BUILT_LINK } from '@/ui/copy-batch-6';
import { finishedOn, written } from '@/ui/finished/finished-test-kit';
import { forgetTyped } from '@/ui/own/typed';
import App, { explainBack, mapLeave, type Screen } from './App';

const LOAD = { timeout: 5000 };
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'm' } as const;
const T = Date.UTC(2026, 9, 1, 12);

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
  forgetTyped();
});

function app() {
  const s = new ScriptedProvider([]);
  const provider = { id: 'ollama' as const, model: 'm', listModels: () => s.listModels(), structured: s.structured.bind(s), text: s.text.bind(s) };
  render(<App store={store} catalog={catalogOf(testContent())} providerFor={async () => provider} />);
  return userEvent.setup({ delay: null });
}
const nameOf = (habit: string) => testContent().habit(habit).name;
const explainer = () => screen.findByRole('heading', { name: EXPLAINER_HEADING }, LOAD);
const mapSection = () => screen.getByRole('region', { name: EXPLAINER_SECTION_2 });

/** A learner on Home with two finished sessions on the written scenario: `done-new` finished last. */
async function learnerAtHome() {
  await store.saveSettings(firstRunDone as never);
  const w: Scenario = written();
  await store.saveScenario(w);
  const older = finishedOn(w, 'done-old', T);
  const newer = finishedOn(w, 'done-new', T + 60_000);
  await store.saveSession(older.session);
  await store.saveSession(newer.session);
  await store.saveHabits(newer.records);
  const user = app();
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  await screen.findByRole('list', { name: PAST_SESSIONS_HEADING }, LOAD);
  return { user, w, newer: newer.session as SessionState };
}

test('the explainer opens from Welcome and from Home, and Back returns to the screen it came from', async () => {
  // From Welcome: no records are shown, and Back is Welcome again.
  let user = app();
  // Welcome, after the agreement (M4 Task 7).
  await user.click(await screen.findByRole('button', { name: 'I agree' }, LOAD));
  await user.click(await screen.findByRole('link', { name: 'See how the mentor was built' }, LOAD));
  expect(await explainer()).toHaveFocus();
  await waitFor(() => expect(within(mapSection()).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument(), LOAD);
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('button', { name: 'Start' }, LOAD)).toBeInTheDocument();
  cleanup();

  // From Home (X31): the learner's records, with M5, and the newest finished session's replay; Back is Home, at X31.
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  ({ user } = await learnerAtHome());
  await user.click(screen.getByRole('button', { name: HOW_BUILT_LINK }));
  expect(await explainer()).toHaveFocus();
  await waitFor(() => expect(within(mapSection()).getByText(AI_READING_LINE)).toBeInTheDocument(), LOAD);
  expect(within(mapSection()).queryByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeNull();
  expect(await within(screen.getByRole('region', { name: EXPLAINER_SECTION_3 })).findByRole('list', { name: REPLAY_LEAD }, LOAD)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(screen.getByRole('button', { name: HOW_BUILT_LINK })).toHaveFocus(), LOAD);
}, 40_000);

test('a habit chosen in the explainer\'s replay opens the map at it, and Back returns to the explainer as it was', async () => {
  const { user, w } = await learnerAtHome();
  await user.click(screen.getByRole('button', { name: HOW_BUILT_LINK }));
  await explainer();
  const steps = await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD);
  const habit = w.points[1].habit;
  await user.click(within(steps).getByRole('button', { name: nameOf(habit) }));
  // The map screen, at that habit.
  await screen.findByRole('heading', { name: MAP_HEADING }, { timeout: 10_000 });
  await waitFor(() => expect(document.activeElement?.getAttribute('data-node')).toBe(habit), LOAD);
  expect(screen.queryByRole('heading', { name: EXPLAINER_HEADING })).toBeNull();
  // Back: the explainer, opened from Home still (its records and its replay), with focus on the control that opened the map (the
  // replay's step button for that habit), the story not arriving again; and its own Back still goes Home.
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await explainer();
  const replay = screen.getByRole('region', { name: EXPLAINER_SECTION_3 });
  await waitFor(() => expect(within(replay).getByRole('button', { name: nameOf(habit) })).toHaveFocus(), LOAD);
  expect(document.activeElement?.getAttribute('data-step-habit')).toBe(habit);
  for (const s of document.querySelectorAll('[data-story-step]')) expect(s).not.toHaveAttribute('data-arrive');
  await waitFor(() => expect(within(mapSection()).getByText(AI_READING_LINE)).toBeInTheDocument(), LOAD);
  expect(await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(screen.getByRole('button', { name: HOW_BUILT_LINK })).toHaveFocus(), LOAD);
}, 40_000);

/** A store holding a finished session and its records, but no first run: the app opens on Welcome. */
async function storedButWelcome() {
  const w: Scenario = written();
  await store.saveScenario(w);
  const f = finishedOn(w, 'done-w', T);
  await store.saveSession(f.session);
  await store.saveHabits(f.records);
  const user = app();
  // Welcome, after the agreement (M4 Task 7).
  await user.click(await screen.findByRole('button', { name: 'I agree' }, LOAD));
  await user.click(await screen.findByRole('link', { name: 'See how the mentor was built' }, LOAD));
  await explainer();
  await waitFor(() => expect(within(mapSection()).getByRole('group', { name: /^Habit map:/ })).toBeInTheDocument(), LOAD);
  return { user, w };
}

test('from Welcome, with a finished session stored, the explainer shows no replay and no records', async () => {
  await storedButWelcome();
  expect(within(mapSection()).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument();
  expect(within(mapSection()).queryByText(AI_READING_LINE)).toBeNull();
  const replay = screen.getByRole('region', { name: EXPLAINER_SECTION_3 });
  expect(within(replay).getByText(REPLAY_BEFORE_ANY)).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: REPLAY_LEAD })).toBeNull();
}, 40_000);

test('the map screen opened from a Welcome explainer shows no evidence: no M5, no state, no "Not met yet"', async () => {
  const { user, w } = await storedButWelcome();
  const habit = w.points[0].habit;
  const node = mapSection().querySelector<SVGGElement>(`[data-node="${habit}"]`)!;
  await act(async () => node.focus());
  await user.keyboard('{Enter}');
  await screen.findByRole('heading', { name: MAP_HEADING }, { timeout: 10_000 });
  const group = await screen.findByRole('group', { name: /^Habit map:/ }, LOAD);
  expect(screen.queryByText(AI_READING_LINE)).toBeNull();
  expect(group.querySelector('[data-state-text]')).toBeNull();
  for (const n of group.querySelectorAll('[data-node]')) expect(n.getAttribute('aria-label') ?? '').not.toContain(NOT_MET_YET);
  // Back: the explainer from Welcome, at the map section.
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await explainer();
  await waitFor(() => expect(mapSection().contains(document.activeElement)).toBe(true), LOAD);
}, 40_000);

test('Back returns to the screen it came from: Welcome, Home at X31, or Settings as it was', () => {
  expect(explainBack({ name: 'explain', from: 'welcome' })).toEqual({ name: 'welcome' });
  expect(explainBack({ name: 'explain', from: 'home' })).toEqual({ name: 'home', focusOn: { to: 'explain' } });
  // From Settings (its link is Task 11's): Settings again, over the screen it was itself opened from.
  const settings: Screen = { name: 'settings', back: { name: 'home' }, provider: null };
  expect(explainBack({ name: 'explain', from: 'settings', back: settings })).toBe(settings);
  // The map opened from inside the explainer returns to the explainer as it was.
  const at: Extract<Screen, { name: 'explain' }> = { name: 'explain', from: 'settings', back: settings };
  expect(mapLeave({ from: { name: 'explain' }, explainBack: at })).toEqual({ kind: 'explain', screen: at });
});
