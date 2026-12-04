// The replay in the app (M3 Task 9): M54 on a finished view opens it; a habit chosen there opens the map at it; each Back returns
// where the learner came from, the whole way. The frozen test content only.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { Scenario } from '@/content/schema';
import { ownAt, ownScenario, withOwn } from '@/engine/own/own-test-kit';
import { applySession, mapMoves } from '@/engine/progress';
import { finish } from '@/engine/reflect';
import { TERMS_VERSION } from '@/engine/sample';
import type { SessionState } from '@/engine/session';
import { at } from '@/ui/session/session-test-kit';
import { ScriptedProvider } from '@/provider/scripted';
import { openStore, type Store } from '@/store/db';
import { forgetKeys, getKey, SEALED_KEY_ITEM, setKey } from '@/store/keys';
import { sealKey } from '@/store/vault';
import { testContent } from '@/test-content';
import { PASSPHRASE_LABEL, STORED_KEY_STEP } from '@/ui/copy-batch-9';
import { MAP_HEADING, PAST_SESSIONS_HEADING, REPLAY_HEADING, REPLAY_LEAD, REPLAY_LINK, REPLAY_OWN } from '@/ui/copy-batch-5';
import { finishedOn, written } from '@/ui/finished/finished-test-kit';
import { OWN_TEXT_HEADING } from '@/ui/own/finished-copy';
import { forgetTyped } from '@/ui/own/typed';
import App, { mapLeave } from './App';

const LOAD = { timeout: 5000 };
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'm' } as const;
const T = Date.UTC(2026, 9, 1, 12);

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings(firstRunDone as never);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
  forgetTyped();
});

async function home() {
  const s = new ScriptedProvider([]);
  const provider = { id: 'ollama' as const, model: 'm', listModels: () => s.listModels(), structured: s.structured.bind(s), text: s.text.bind(s) };
  render(<App store={store} catalog={catalogOf(testContent())} providerFor={async () => provider} />);
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  const list = await screen.findByRole('list', { name: PAST_SESSIONS_HEADING }, LOAD);
  return { list, user: userEvent.setup({ delay: null }) };
}
const nameOf = (habit: string) => testContent().habit(habit).name;
const replayList = () => screen.findByRole('list', { name: REPLAY_LEAD }, LOAD);

test('finished view, M54, the replay, a habit, the map: Back returns to the replay, and Back again to the finished view', async () => {
  const w: Scenario = written();
  await store.saveScenario(w);
  const f = finishedOn(w, 'done-r', T);
  await store.saveSession(f.session);
  await store.saveHabits(f.records);
  const { list, user } = await home();
  await user.click(within(list).getByRole('button', { name: new RegExp(w.title) }));
  await screen.findByRole('heading', { level: 2, name: `Scenario: ${w.title}` }, LOAD);

  await user.click(screen.getByRole('button', { name: REPLAY_LINK }));
  // Once the layout is read (the heading shown while it loads is replaced by the replay's own, which takes focus).
  const steps = await replayList();
  expect(screen.getByRole('heading', { level: 2, name: REPLAY_HEADING })).toHaveFocus();
  const habit = w.points[1].habit;
  await user.click(within(steps).getByRole('button', { name: nameOf(habit) }));

  // The map, opened at that habit.
  await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 10_000 });
  expect(screen.getByRole('heading', { name: MAP_HEADING })).toBeInTheDocument();
  await waitFor(() => expect(document.activeElement?.getAttribute('data-node')).toBe(habit), LOAD);
  expect(screen.queryByRole('heading', { name: REPLAY_HEADING })).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await replayList()).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: REPLAY_HEADING })).toHaveFocus();

  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { level: 2, name: `Scenario: ${w.title}` }, LOAD)).toHaveFocus();
  // And the finished view keeps its own Back: Home, with focus on the row that opened it.
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(document.activeElement?.closest('[data-past-row]')?.getAttribute('data-past-row')).toBe('done-r'), LOAD);
}, 40_000);

test("a name in the finished view's \"What moved on your map\" opens the map at it, and Back returns to the finished view", async () => {
  const w: Scenario = written();
  await store.saveScenario(w);
  const f = finishedOn(w, 'done-m', T);
  await store.saveSession(f.session);
  await store.saveHabits(f.records);
  const { list, user } = await home();
  await user.click(within(list).getByRole('button', { name: new RegExp(w.title) }));
  await screen.findByRole('heading', { level: 2, name: `Scenario: ${w.title}` }, LOAD);
  const habit = f.session.map![0].habit;
  await user.click(within(screen.getByRole('list', { name: 'What moved on your map' })).getByRole('button', { name: nameOf(habit) }));
  await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 10_000 });
  await waitFor(() => expect(document.activeElement?.getAttribute('data-node')).toBe(habit), LOAD);
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { level: 2, name: `Scenario: ${w.title}` }, { timeout: 10_000 })).toHaveFocus();
}, 40_000);

test("the own finished view shows M54, whose replay labels the model's reasons, and Back returns to it", async () => {
  const own = ownScenario();
  await store.saveScenario(own);
  const done = finish(ownAt('reflect', own, 'own-r'), T);
  await store.saveSession(done);
  await store.saveHabits(applySession([], done, own));
  const { list, user } = await home();
  await user.click(within(list).getByRole('button', { name: new RegExp(own.title) }));
  expect(await screen.findByRole('heading', { name: OWN_TEXT_HEADING }, LOAD)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: REPLAY_LINK }));
  expect(await replayList()).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: REPLAY_HEADING })).toHaveFocus();
  expect(screen.getByText(REPLAY_OWN)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: OWN_TEXT_HEADING }, LOAD)).toBeInTheDocument();
}, 40_000);

/** A session at Reflect, resumed from Home, with an unsent reply typed into the changed fact's box. */
async function atReflectTyped(id: string) {
  const state: SessionState = { ...at('reflect', 'guided', id), narrative: 'The session, told.' };
  await store.saveSession(state);
  const s = new ScriptedProvider([]);
  const provider = { id: 'ollama' as const, model: 'm', listModels: () => s.listModels(), structured: s.structured.bind(s), text: s.text.bind(s) };
  render(<App store={store} catalog={catalogOf(testContent())} providerFor={async () => provider} />);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole('button', { name: /Pick up where you left off/ }, LOAD));
  await user.click(await screen.findByRole('textbox', { name: CHANGED_FACT_BOX }, LOAD));
  await user.paste(TYPED);
  return { user, state };
}
const CHANGED_FACT_BOX = 'Your answer to the changed fact';
const TYPED = 'It would still hold, since the date is not the point.';
/** Reflect, resumed, with the reply as it was typed, and not Home. */
async function expectReflectTyped() {
  expect(await screen.findByRole('button', { name: REPLAY_LINK }, { timeout: 10_000 })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: CHANGED_FACT_BOX })).toHaveValue(TYPED);
  expect(screen.queryByRole('heading', { name: 'What would you like to work on?' })).toBeNull();
}

test("Reflect's M54 opens the replay, and Back resumes Reflect with the unsent reply as typed", async () => {
  const { user, state } = await atReflectTyped('reflect-r1');
  await user.click(screen.getByRole('button', { name: REPLAY_LINK }));
  expect(await replayList()).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: REPLAY_HEADING })).toHaveFocus();
  // The replay is of this session: its scenario's chain, in order.
  const scenario = testContent().scenario(state.scenarioId);
  expect(within(screen.getByRole('list', { name: REPLAY_LEAD })).getAllByRole('button').map((b) => b.textContent)).toEqual(scenario.points.map((p) => nameOf(p.habit)));
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await expectReflectTyped();
}, 40_000);

test('Reflect, M54, the replay, a habit, the map: Back returns to the replay, and Back again resumes Reflect with the reply', async () => {
  const { user, state } = await atReflectTyped('reflect-r2');
  await user.click(screen.getByRole('button', { name: REPLAY_LINK }));
  const habit = testContent().scenario(state.scenarioId).points[2].habit;
  await user.click(within(await replayList()).getByRole('button', { name: nameOf(habit) }));
  await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 10_000 });
  await waitFor(() => expect(document.activeElement?.getAttribute('data-node')).toBe(habit), LOAD);
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await replayList()).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: REPLAY_HEADING })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await expectReflectTyped();
}, 40_000);

test("Reflect's unsent reply survives the stored key's passphrase step on the way back (web, a key remembered on this device)", async () => {
  // Anthropic saved and its key remembered here, sealed; this tab has the key in memory, so the session opens.
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: 'claude-x' } as never);
  const sealed = JSON.stringify(await sealKey('sk-ant-test-not-a-real-key', 'the passphrase'));
  localStorage.setItem(SEALED_KEY_ITEM, sealed);
  setKey('anthropic', 'sk-ant-test-not-a-real-key');
  const state: SessionState = { ...at('reflect', 'guided', 'reflect-k1'), narrative: 'The session, told.' };
  await store.saveSession(state);
  const s = new ScriptedProvider([]);
  const keyed = async (st: Store) => {
    const { model } = await st.getSettings();
    if (!model || !getKey('anthropic')) return null;
    return { id: 'anthropic' as const, model, listModels: () => s.listModels(), structured: s.structured.bind(s), text: s.text.bind(s) };
  };
  render(<App store={store} catalog={catalogOf(testContent())} providerFor={keyed} />);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole('button', { name: /Pick up where you left off/ }, LOAD));
  await user.click(await screen.findByRole('textbox', { name: CHANGED_FACT_BOX }, LOAD));
  await user.paste(TYPED);
  await user.click(screen.getByRole('button', { name: REPLAY_LINK }));
  expect(await replayList()).toBeInTheDocument();
  // The key leaves memory (as a reload would leave it), the sealed copy stays: Back asks for the passphrase on the way.
  await forgetKeys();
  localStorage.setItem(SEALED_KEY_ITEM, sealed);
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await screen.findByRole('heading', { name: STORED_KEY_STEP }, LOAD);
  await user.type(screen.getByLabelText(PASSPHRASE_LABEL), 'the passphrase');
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await expectReflectTyped();
  localStorage.clear();
}, 40_000);

test("a name in the own finished view's \"What moved on your map\" opens the map at it, and Back returns to the own finished view", async () => {
  const own = ownScenario();
  await store.saveScenario(own);
  // Finished with the map kept, as a session finished since the map was kept is stored.
  const ended = finish(ownAt('reflect', own, 'own-m'), T);
  const done = { ...ended, map: mapMoves([], ended, own, (h) => withOwn(own).sampleOnly(h)) };
  await store.saveSession(done);
  await store.saveHabits(applySession([], done, own));
  const { list, user } = await home();
  await user.click(within(list).getByRole('button', { name: new RegExp(own.title) }));
  expect(await screen.findByRole('heading', { name: OWN_TEXT_HEADING }, LOAD)).toBeInTheDocument();
  const moved = screen.getByRole('list', { name: 'What moved on your map' });
  const first = within(moved).getAllByRole('button')[0];
  const habit = own.points.map((p) => p.habit).find((h) => nameOf(h) === first.textContent)!;
  await user.click(first);
  await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 10_000 });
  await waitFor(() => expect(document.activeElement?.getAttribute('data-node')).toBe(habit), LOAD);
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: OWN_TEXT_HEADING }, { timeout: 10_000 })).toBeInTheDocument();
  // And its own Back is as it was: opened from Past sessions, Back to Home, at the row that opened it.
  await user.click(screen.getByRole('button', { name: 'Back to Home' }));
  await waitFor(() => expect(document.activeElement?.closest('[data-past-row]')?.getAttribute('data-past-row')).toBe('own-m'), LOAD);
}, 40_000);

test("Back from a map opened from the replay returns to that replay, as it was", () => {
  const replay = { name: 'replay' as const, scenario: null, session: null, back: { name: 'home' as const } };
  expect(mapLeave({ from: { name: 'replay' }, replayBack: replay })).toEqual({ kind: 'replay', screen: replay });
  // Without the replay to return to, Home.
  expect(mapLeave({ from: { name: 'replay' } })).toEqual({ kind: 'screen' });
});
