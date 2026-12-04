// Teach-back's screen (M3 Task 7): a learner whose habit is Repeated explains it to a simulated first-year, answers the first-year's
// question about a short case, and is shown the mentor's reading. A teach-back is stored only after a usable reading; leaving,
// cancelling, "I'm not sure" and could-not-assess store nothing. Reflect says a habit the session moved to Repeated (M49), as text;
// the finished view's M49 opens the map at it, where it is offered.
// The frozen test content and a scripted provider throughout: no model is called.
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import type { HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import {
  PAST_SESSIONS_HEADING,
  REFLECT_NOW_REPEATED,
  SEE_MAP,
  TEACH_ANSWER_BOX,
  TEACH_ANSWER_MISSING,
  TEACH_ASK,
  TEACH_CARD_WORDS,
  TEACH_COUNTER,
  TEACH_CREDITED,
  TEACH_LEAVE,
  TEACH_NOT_YET,
  TEACH_NOT_YET_OPEN,
  TEACH_OFFER,
  TEACH_OVER,
  TEACH_SEND,
  TEACH_SEND_ANSWER,
  TEACH_SPEAKER,
  TEACH_STANDING,
  TEACH_WAITING,
  TEACH_WHEN_MISSING,
  TEACH_WHEN_NOT_MISSING,
} from '@/ui/copy-batch-5';
import { COULD_NOT_ASSESS } from '@/ui/failures';
import { STATE_NAME } from '@/ui/state-names';
import { at, freshStore, s as friday, store } from '@/ui/session/session-test-kit';
import { ownAt, ownScenario } from '@/engine/own/own-test-kit';
import { SessionView } from '@/ui/session/SessionView';
import App, { SETTINGS_UNREADABLE } from '@/App';
import { TEACH_ANSWER_COUNT, TEACH_FIRST_YEAR_REFUSED, TEACH_SAVE_FAILED } from '@/ui/copy-batch-7';
import { READING } from '@/ui/own/OwnRead';
import { TeachBack } from './TeachBack';

const content = testContent();
const catalog = () => catalogOf(content);
/** The habit taught back here: a card of the frozen test content. */
const HABIT = 'offer-a-yes-if';
const NAME = content.habit(HABIT).name;
const OTHER = 'why-now';

const EXPLANATION =
  'Reach for it when the business wants a term you cannot grant as asked, but a condition could make it safe. Skip it when the ask breaks the law or a rule we never bend, since no condition fixes that.';
const CASE = 'A sales lead wants a longer payment window for a small customer, and finance says the cash can wait a month.';
const QUESTION = 'Would you still offer a condition here?';
const ANSWER = 'Yes, a short extension tied to a signed renewal keeps the cash risk small.';
const WHEN = 'wants a term you cannot grant as asked';
const WHEN_NOT = 'the ask breaks the law';
const ANSWERED = 'a short extension tied to a signed renewal';
const NOTE = 'The explanation names a condition for a hard ask and a line that no condition crosses.';

const part = (quote: string, shown = true) => ({ shown, quote: shown ? quote : '' });
const reading = (over: Record<string, unknown> = {}) => ({ when: part(WHEN), when_not: part(WHEN_NOT), answered: part(ANSWERED), note: NOTE, ...over });
const year = (reply: unknown = { case: CASE, question: QUESTION }, gate?: string): ScriptEntry => ({ purpose: 'teachback_question', reply, ...(gate ? { gate } : {}) });
const read = (reply: unknown = reading(), gate?: string): ScriptEntry => ({ purpose: 'teachback_read', reply, ...(gate ? { gate } : {}) });
const callsOf = (p: ScriptedProvider, purpose: string) => p.calls.filter((c) => c.purpose === purpose);

const repeated = (habit = HABIT): HabitRecord => ({
  habit,
  state: 'repeated',
  evidence: [
    { sessionId: 'a', scenarioId: 'sa', at: 1, outcome: 'unaided', help: [], quote: '' },
    { sessionId: 'b', scenarioId: 'sb', at: 2, outcome: 'unaided', help: [], quote: '' },
  ],
});
const recordOf = async (habit = HABIT) => (await store.getHabits<HabitRecord>()).find((r) => r.habit === habit);

/** Screens that read the store take their time on a loaded suite: the wait the other App tests give Home. */
const LOAD = { timeout: 5000 };

beforeEach(async () => {
  await freshStore();
  forgetKeys();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
});

/** The screen on its own, over a store where HABIT is Repeated. */
async function teach(script: ScriptEntry[], records: HabitRecord[] = [repeated()]) {
  await store.saveHabits(records);
  const provider = new ScriptedProvider(script);
  const onDone = vi.fn();
  render(<TeachBack habit={HABIT} catalog={catalog()} store={store} provider={provider} onDone={onDone} />);
  await screen.findByRole('heading', { name: NAME }, LOAD);
  return { provider, onDone, user: userEvent.setup({ delay: null }) };
}
const explanationBox = () => screen.getByRole('textbox', { name: TEACH_ASK(NAME) });
const answerBox = () => screen.getByRole('textbox', { name: TEACH_ANSWER_BOX });
const sendButton = () => screen.getByRole('button', { name: TEACH_SEND });
const sendAnswerButton = () => screen.getByRole('button', { name: TEACH_SEND_ANSWER });
const firstYear = () => screen.findByRole('region', { name: TEACH_SPEAKER }, LOAD);

async function explain(user: ReturnType<typeof userEvent.setup>, text = EXPLANATION) {
  await user.click(explanationBox());
  await user.paste(text);
  await user.click(sendButton());
  await firstYear();
}
async function answer(user: ReturnType<typeof userEvent.setup>, text = ANSWER) {
  await user.click(answerBox());
  await user.paste(text);
  await user.click(sendAnswerButton());
}

const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'm' } as const;

/** The app, opened on Home over a store where the first run is done, its provider the one given (null: none usable). */
async function app(provider: Provider | null) {
  await store.saveSettings(firstRunDone as never);
  const providerFor = vi.fn(async () => provider);
  render(<App store={store} catalog={catalog()} providerFor={providerFor} />);
  const user = userEvent.setup({ delay: null });
  return { providerFor, user };
}
async function toPanel(user: ReturnType<typeof userEvent.setup>, habit: string, state: string) {
  await user.click(await screen.findByRole('button', { name: SEE_MAP }, LOAD));
  await screen.findByRole('group', { name: /^Habit map:/ }, LOAD);
  await user.click(screen.getByRole('button', { name: `${content.habit(habit).name}, ${state}` }));
  return screen.findByRole('dialog', { name: content.habit(habit).name }, LOAD);
}

test('teach-back is not offered before Repeated', async () => {
  const practisedOther: HabitRecord = { habit: OTHER, state: 'practised', evidence: [{ sessionId: 'a', scenarioId: 'sa', at: 1, outcome: 'unaided', help: [], quote: '' }] };
  await store.saveHabits([practisedOther, repeated()]);
  const { user } = await app(new ScriptedProvider([]));
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  // Practiced: the line before Repeated, and no offer.
  let panel = await toPanel(user, OTHER, STATE_NAME.practised);
  expect(within(panel).getByText(TEACH_NOT_YET_OPEN)).toBeInTheDocument();
  expect(within(panel).queryByRole('button', { name: TEACH_OFFER })).toBeNull();
  await user.keyboard('{Escape}');
  // Repeated: the offer, which opens the teach-back screen on that habit.
  await user.click(screen.getByRole('button', { name: `${NAME}, ${STATE_NAME.repeated}` }));
  panel = await screen.findByRole('dialog', { name: NAME }, LOAD);
  expect(within(panel).queryByText(TEACH_NOT_YET_OPEN)).toBeNull();
  await user.click(within(panel).getByRole('button', { name: TEACH_OFFER }));
  expect(await screen.findByRole('heading', { name: NAME }, LOAD)).toHaveFocus();
  expect(screen.getByText(TEACH_ASK(NAME))).toBeInTheDocument();
});

test('with no provider, Teach it back opens setup first, as Home\'s doors do', async () => {
  await store.saveHabits([repeated()]);
  const { user, providerFor } = await app(new ScriptedProvider([]));
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  const panel = await toPanel(user, HABIT, STATE_NAME.repeated);
  providerFor.mockResolvedValue(null);
  await user.click(within(panel).getByRole('button', { name: TEACH_OFFER }));
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' }, LOAD)).toBeInTheDocument();
  expect(screen.queryByText(TEACH_ASK(NAME))).toBeNull();
  // Cancel goes back to the map.
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('group', { name: /^Habit map:/ }, LOAD)).toBeInTheDocument();
});

test('the word limit counts the text as typed', async () => {
  const { user, provider } = await teach([year()]);
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
  // Empty, and spaces alone: nothing to send.
  expect(sendButton()).toBeDisabled();
  await user.click(explanationBox());
  await user.paste('   \n  ');
  expect(screen.getByText(TEACH_COUNTER(0))).toBeInTheDocument();
  expect(sendButton()).toBeDisabled();
  // 151 words: over, with M35, and Send does nothing.
  await user.clear(explanationBox());
  await user.paste(`  ${words(151)}  `);
  expect(screen.getByText(TEACH_COUNTER(151))).toBeInTheDocument();
  expect(screen.getByText(TEACH_OVER)).toBeInTheDocument();
  expect(sendButton()).toBeDisabled();
  await user.click(sendButton());
  expect(provider.calls).toHaveLength(0);
  // 150 words, with the spaces round them as typed: sendable, and sent exactly as typed.
  await user.clear(explanationBox());
  const typed = `  ${words(150)}\n`;
  await user.paste(typed);
  expect(screen.getByText(TEACH_COUNTER(150))).toBeInTheDocument();
  expect(screen.queryByText(TEACH_OVER)).toBeNull();
  expect(sendButton()).toBeEnabled();
  await user.click(sendButton());
  await firstYear();
  expect(callsOf(provider, 'teachback_question')).toHaveLength(1);
  expect(provider.calls[0].user).toContain(typed);
});

test('nothing is sent before Send to the first-year', async () => {
  const { user, provider } = await teach([year(), read()]);
  await user.click(explanationBox());
  await user.paste(EXPLANATION);
  expect(provider.calls).toHaveLength(0);
  await user.click(sendButton());
  await firstYear();
  expect(provider.calls.map((c) => c.purpose)).toEqual(['teachback_question']);
  // The answer, too, goes only on its own Send.
  await user.click(answerBox());
  await user.paste(ANSWER);
  expect(provider.calls).toHaveLength(1);
  await user.click(sendAnswerButton());
  await screen.findByText(TEACH_CREDITED, {}, LOAD);
  expect(provider.calls.map((c) => c.purpose)).toEqual(['teachback_question', 'teachback_read']);
  expect(provider.calls[1].user).toContain(EXPLANATION);
  expect(provider.calls[1].user).toContain(ANSWER);
});

test('cancelling while the first-year writes leaves nothing stored', async () => {
  const before = repeated();
  const { user, provider } = await teach([year({ hang: true }), year(), read({ hang: true })], [before]);
  await user.click(explanationBox());
  await user.paste(EXPLANATION);
  await user.click(sendButton());
  expect(await screen.findByText(TEACH_WAITING, {}, LOAD)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  // Back to the explanation, as typed; nothing stored.
  expect(explanationBox()).toHaveValue(EXPLANATION);
  expect(screen.queryByText(TEACH_WAITING)).toBeNull();
  expect(await recordOf()).toEqual(before);
  // Cancelling while the mentor reads stores nothing either.
  await user.click(sendButton());
  await firstYear();
  await user.click(answerBox());
  await user.paste(ANSWER);
  await user.click(sendAnswerButton());
  await waitFor(() => expect(callsOf(provider, 'teachback_read')).toHaveLength(1));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(answerBox()).toHaveValue(ANSWER);
  // Give a late write every chance to land.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(await recordOf()).toEqual(before);
});

test('a credited reading saves the teach-back and the map shows Taught back', async () => {
  await store.saveHabits([repeated()]);
  const provider = new ScriptedProvider([year(), read()]);
  const { user } = await app(provider);
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  const panel = await toPanel(user, HABIT, STATE_NAME.repeated);
  await user.click(within(panel).getByRole('button', { name: TEACH_OFFER }));
  await screen.findByRole('heading', { name: NAME }, LOAD);
  await explain(user);
  await answer(user);
  expect(await screen.findByText(TEACH_CREDITED, {}, LOAD)).toBeInTheDocument();
  for (const missing of [TEACH_NOT_YET, TEACH_WHEN_MISSING, TEACH_WHEN_NOT_MISSING, TEACH_ANSWER_MISSING, TEACH_CARD_WORDS]) {
    expect(screen.queryByText(missing)).toBeNull();
  }
  const r = (await recordOf())!;
  expect(r.state).toBe('taught_back');
  expect(r.teachBacks).toHaveLength(1);
  expect(r.teachBacks![0]).toMatchObject({
    explanation: EXPLANATION, caseText: CASE, question: QUESTION, answer: ANSWER, note: NOTE, taught: true,
    read: { when: { shown: true, quote: WHEN }, whenNot: { shown: true, quote: WHEN_NOT }, answered: { shown: true, quote: ANSWERED } },
  });
  expect(r.teachBacks![0].cardWords).toBeUndefined();
  // Back to the map, once the save has landed: it is read again, at that habit, which now shows Taught back.
  await waitFor(() => expect(screen.getByRole('button', { name: TEACH_LEAVE })).toBeEnabled(), LOAD);
  await user.click(screen.getByRole('button', { name: TEACH_LEAVE }));
  await screen.findByRole('group', { name: /^Habit map:/ }, LOAD);
  await waitFor(() => expect(screen.getByRole('button', { name: `${NAME}, ${STATE_NAME.taught_back}` })).toHaveFocus(), LOAD);
  // Home, the map, the screen and the map again: each loads on a busy suite.
}, 20000);

test('a reading that is not credited says what is missing and keeps the state', async () => {
  const { user } = await teach([year(), read(reading({ when_not: part('', false) }))]);
  await explain(user);
  await answer(user);
  expect(await screen.findByText(TEACH_NOT_YET, {}, LOAD)).toBeInTheDocument();
  expect(screen.getByText(TEACH_WHEN_NOT_MISSING)).toBeInTheDocument();
  expect(screen.queryByText(TEACH_WHEN_MISSING)).toBeNull();
  expect(screen.queryByText(TEACH_ANSWER_MISSING)).toBeNull();
  expect(screen.queryByText(TEACH_CREDITED)).toBeNull();
  expect(screen.queryByText(TEACH_CARD_WORDS)).toBeNull();
  expect(screen.getByText(NOTE)).toBeInTheDocument();
  // Kept as a try; the state stays Repeated.
  const r = (await recordOf())!;
  expect(r.state).toBe('repeated');
  expect(r.teachBacks).toHaveLength(1);
  expect(r.teachBacks![0]).toMatchObject({ taught: false, read: { whenNot: { shown: false, quote: '' } } });
});

test('a quote refused for the card\'s words shows M42', async () => {
  const pasted = content.habit(HABIT).when_to_use[1];
  const explanation = `${pasted}. Skip it when the ask breaks the law or a rule we never bend.`;
  const { user } = await teach([year(), read(reading({ when: part(pasted.split(' ').slice(2, 8).join(' ')) }))]);
  await explain(user, explanation);
  await answer(user);
  expect(await screen.findByText(TEACH_CARD_WORDS, {}, LOAD)).toBeInTheDocument();
  expect(screen.getByText(TEACH_NOT_YET)).toBeInTheDocument();
  expect(screen.getByText(TEACH_WHEN_MISSING)).toBeInTheDocument();
  const r = (await recordOf())!;
  expect(r.state).toBe('repeated');
  expect(r.teachBacks![0]).toMatchObject({ taught: false, cardWords: true });
});

test('could-not-assess stores nothing and offers Try again', async () => {
  for (const reason of ['unusable', 'refused', 'network'] as const) {
    cleanup();
    await freshStore();
    const before = repeated();
    // An unusable reply is asked for again before the call gives up: every ask of the first try fails.
    const fails = reason === 'unusable' ? 1 + MAX_REASKS : 1;
    const { user, provider } = await teach([year(), ...Array.from({ length: fails }, () => read({ fail: reason })), read()], [before]);
    await explain(user);
    await answer(user);
    const alert = await screen.findByRole('alert', {}, LOAD);
    expect(alert).toHaveTextContent(COULD_NOT_ASSESS);
    expect(screen.queryByText(TEACH_CREDITED)).toBeNull();
    expect(screen.queryByText(TEACH_NOT_YET)).toBeNull();
    expect(await recordOf()).toEqual(before);
    // Try again sends the reading again with the same texts, and does not ask the first-year again.
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(TEACH_CREDITED, {}, LOAD)).toBeInTheDocument();
    expect(callsOf(provider, 'teachback_question')).toHaveLength(1);
    const reads = callsOf(provider, 'teachback_read');
    expect(reads).toHaveLength(fails + 1);
    expect(reads[fails].user).toBe(reads[0].user);
    expect((await recordOf())!.teachBacks).toHaveLength(1);
  }
  // Three runs of the screen, each loading it afresh.
}, 20000);

test('"I\'m not sure" stores nothing, reads nothing and shows only what the answer left out', async () => {
  const before = repeated();
  const { user, provider } = await teach([year(), read()], [before]);
  await explain(user);
  // Whether the reading's status line is ever drawn, from the moment the answer is sent.
  let announced = false;
  const watch = new MutationObserver(() => {
    if (document.body.textContent?.includes(READING)) announced = true;
  });
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  await answer(user, "I'm not sure");
  const outcome = await screen.findByRole('region', { name: TEACH_NOT_YET }, LOAD);
  watch.disconnect();
  expect(announced).toBe(false);
  // The outcome takes focus as it arrives.
  expect(outcome).toHaveFocus();
  expect(screen.getByText(TEACH_ANSWER_MISSING)).toBeInTheDocument();
  // Nothing read the explanation, so nothing is said of it.
  for (const never of [TEACH_WHEN_MISSING, TEACH_WHEN_NOT_MISSING, TEACH_CREDITED, TEACH_CARD_WORDS]) expect(screen.queryByText(never)).toBeNull();
  expect(callsOf(provider, 'teachback_read')).toHaveLength(0);
  expect(await recordOf()).toEqual(before);
  // It offers to answer again, to the same question.
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(answerBox()).toHaveFocus();
  expect(screen.getByText(QUESTION)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: TEACH_LEAVE })).toBeInTheDocument();
});

test('the first-year is labelled simulated and the standing line is always shown', async () => {
  const { user } = await teach([year(undefined, 'year'), read()]);
  expect(screen.getByText(TEACH_STANDING)).toBeInTheDocument();
  await user.click(explanationBox());
  await user.paste(EXPLANATION);
  await user.click(sendButton());
  await screen.findByText(TEACH_WAITING, {}, LOAD);
  expect(screen.getByText(TEACH_STANDING)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: TEACH_LEAVE })).toBeInTheDocument();
  cleanup();
  await freshStore();
  const second = await teach([year(), read()]);
  await explain(second.user);
  const region = await firstYear();
  expect(within(region).getByText(TEACH_SPEAKER)).toBeInTheDocument();
  expect(TEACH_SPEAKER).toContain('(simulated)');
  // The first-year is never set in the mentor's serif.
  for (const text of [CASE, QUESTION]) {
    const el = within(region).getByText(text);
    expect(el.closest('[data-speaker="mentor"]')).toBeNull();
    expect(el.closest('[style*="--font-voice"]')).toBeNull();
  }
  expect(screen.getByText(TEACH_STANDING)).toBeInTheDocument();
  await answer(second.user);
  const note = await screen.findByText(NOTE, {}, LOAD);
  // The mentor's note, and only it, is in the serif.
  expect(note.closest('[data-speaker="mentor"]')).not.toBeNull();
  expect(note.getAttribute('style') ?? '').toContain('--font-voice');
  expect(screen.getByText(TEACH_STANDING)).toBeInTheDocument();
  const voiced = [...document.querySelectorAll('[style*="--font-voice"]')].map((e) => e.textContent);
  expect(voiced).toEqual([NOTE]);
});

test('the screen can be completed by keyboard and focus moves to each new part as it arrives', async () => {
  const { user, onDone } = await teach([year(), read()]);
  expect(screen.getByRole('heading', { name: NAME })).toHaveFocus();
  await user.tab();
  expect(explanationBox()).toHaveFocus();
  await user.keyboard(EXPLANATION);
  await user.tab();
  expect(sendButton()).toHaveFocus();
  await user.keyboard('{Enter}');
  // The first-year's case and question take focus as they arrive.
  const region = await firstYear();
  await waitFor(() => expect(region).toHaveFocus(), LOAD);
  await user.tab();
  expect(answerBox()).toHaveFocus();
  await user.keyboard(ANSWER);
  await user.tab();
  expect(sendAnswerButton()).toHaveFocus();
  await user.keyboard('{Enter}');
  // Then the reading.
  const outcome = await screen.findByRole('region', { name: TEACH_CREDITED }, LOAD);
  await waitFor(() => expect(outcome).toHaveFocus(), LOAD);
  // And M48 is reached by keyboard and leaves.
  await waitFor(() => expect(screen.getByRole('button', { name: TEACH_LEAVE })).toBeEnabled(), LOAD);
  for (let i = 0; i < 5 && document.activeElement !== screen.getByRole('button', { name: TEACH_LEAVE }); i++) await user.tab();
  expect(screen.getByRole('button', { name: TEACH_LEAVE })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('Reflect says M49 for a habit it moved to Repeated, and not otherwise, as plain text: no link, no button', async () => {
  // Friday signature's points: who-else-is-affected (0), why-now (1), offer-a-yes-if (2). Here point 1 and 2 are done unaided.
  const base = at('reflect', 'guided', 'reflect-tb');
  const points = base.points.map((p, i) => (i === 0 ? p : { ...p, outcome: 'unaided' as const, help: [] }));
  const state: SessionState = { ...base, points, narrative: 'The session, told.' };
  const [p0, p1, p2] = friday.points.map((p) => p.habit);
  const before: HabitRecord[] = [
    // Already Repeated before this session: it stays, and is not offered again here.
    repeated(p0),
    // Practiced on another scenario: this session makes it Repeated.
    { habit: p1, state: 'practised', evidence: [{ sessionId: 'old', scenarioId: 'other', at: 1, outcome: 'unaided', help: [], quote: '' }] },
  ];
  await store.saveHabits(before);
  // p2 has no record: this session makes it Practiced, not Repeated.
  await store.saveSession(state);
  render(<SessionView store={store} catalog={catalog()} provider={new ScriptedProvider([])} sessionId={state.id} />);
  const m49 = REFLECT_NOW_REPEATED(content.habit(p1).name);
  const line = await screen.findByText(m49, {}, LOAD);
  expect(screen.queryByText(REFLECT_NOW_REPEATED(content.habit(p0).name))).toBeNull();
  expect(screen.queryByText(REFLECT_NOW_REPEATED(content.habit(p2).name))).toBeNull();
  expect(document.body.textContent?.split('is now Repeated').length).toBe(2);
  // The session is not finished, so the habit's record is not yet Repeated: the line is text, and nothing on it can be followed.
  expect(line.closest('button, a, [role="button"], [role="link"], [tabindex]')).toBeNull();
  expect(screen.queryByRole('button', { name: m49 })).toBeNull();
  expect(screen.queryByRole('link', { name: m49 })).toBeNull();
});

// ---- Task 7's review -------------------------------------------------------------------------------------------------------

test('a reading whose save fails shows M87 and stores nothing; Try again retries only the save', async () => {
  const before = repeated();
  const { user, provider } = await teach([year(), read()], [before]);
  const save = vi.spyOn(store, 'saveHabits').mockRejectedValueOnce(new Error('the browser would not keep it'));
  await explain(user);
  await answer(user);
  const alert = await screen.findByRole('alert', {}, LOAD);
  expect(alert).toHaveTextContent(TEACH_SAVE_FAILED);
  // The reading is shown with it; the record is as it was.
  expect(screen.getByText(TEACH_CREDITED)).toBeInTheDocument();
  expect(await recordOf()).toEqual(before);
  // Focus is on the alert's Try again, which retries the save alone: no call to either model.
  const retry = within(alert).getByRole('button', { name: 'Try again' });
  expect(retry).toHaveFocus();
  const calls = provider.calls.length;
  await user.click(retry);
  await waitFor(() => expect(screen.queryByText(TEACH_SAVE_FAILED)).toBeNull(), LOAD);
  expect(provider.calls).toHaveLength(calls);
  expect(save).toHaveBeenCalledTimes(2);
  const r = (await recordOf())!;
  expect(r.state).toBe('taught_back');
  expect(r.teachBacks).toHaveLength(1);
});

test.each([
  ['gone', () => store.eraseAll()],
  ['below Repeated', () => store.saveHabits([{ ...repeated(), state: 'practised' } as HabitRecord])],
])('a reading whose habit record is %s by the save keeps nothing, and says so with M87, not as saved', async (_why, elsewhere) => {
  const { user } = await teach([year(), read()]);
  // Between the screen's opening and the save, the record changed elsewhere (Erase everything in another tab, an import).
  await elsewhere();
  const kept = await store.getHabits<HabitRecord>();
  await explain(user);
  await answer(user);
  const alert = await screen.findByRole('alert', {}, LOAD);
  expect(alert).toHaveTextContent(TEACH_SAVE_FAILED);
  // Nothing was written: the records are as they were at the save.
  expect(await store.getHabits<HabitRecord>()).toEqual(kept);
  expect(within(alert).getByRole('button', { name: 'Try again' })).toHaveFocus();
});

test('once the reading is back, Cancel and Send are gone, and the save that has started shows its outcome', async () => {
  const { user } = await teach([year(), read()]);
  let land: () => void = () => {};
  const real = store.saveHabits.bind(store);
  vi.spyOn(store, 'saveHabits').mockImplementation((h, o) => new Promise<void>((resolve) => (land = () => void real(h, o).then(resolve))));
  await explain(user);
  await answer(user);
  await screen.findByText(TEACH_CREDITED, {}, LOAD);
  // The save is under way: nothing on the screen can cancel it or send a second try.
  await waitFor(() => expect(store.saveHabits).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  expect(screen.queryByRole('button', { name: TEACH_SEND_ANSWER })).toBeNull();
  expect(screen.queryByRole('textbox', { name: TEACH_ANSWER_BOX })).toBeNull();
  // Back to the map waits for the save, so the map it opens shows the try and a failure is said here.
  expect(screen.getByRole('button', { name: TEACH_LEAVE })).toBeDisabled();
  await act(async () => land());
  await waitFor(async () => expect((await recordOf())!.teachBacks).toHaveLength(1));
  await waitFor(() => expect(screen.getByRole('button', { name: TEACH_LEAVE })).toBeEnabled());
  expect(screen.queryByText(TEACH_SAVE_FAILED)).toBeNull();
});

test('the answer counter counts the answer as typed and the box stops at 120 words', async () => {
  const { user } = await teach([year()]);
  await explain(user);
  const box = answerBox();
  const counter = screen.getByText(TEACH_ANSWER_COUNT(0));
  expect(box.getAttribute('aria-describedby')?.split(' ')).toContain(counter.id);
  expect(counter.getAttribute('style') ?? '').toContain('--muted');
  const words = (n: number) => Array.from({ length: n }, (_, i) => `a${i}`).join(' ');
  await user.click(box);
  await user.paste(words(120));
  expect(screen.getByText(TEACH_ANSWER_COUNT(120))).toBeInTheDocument();
  expect(box).toHaveValue(words(120));
  // Pasted over the cap: the box keeps the first 120 words as typed, and the counter says 120.
  await user.clear(box);
  await user.paste(words(130));
  expect(box).toHaveValue(words(120));
  expect(screen.getByText(TEACH_ANSWER_COUNT(120))).toBeInTheDocument();
});

test('a failed reading and a failed first-year call each put focus on Try again; Move on leaves; a refusal says M89', async () => {
  // The first-year declines: M89, focus on its Try again, and the explanation still in its box.
  const first = await teach([year({ fail: 'refused' }), year(), { purpose: 'teachback_read', reply: { fail: 'refused' } }]);
  await first.user.click(explanationBox());
  await first.user.paste(EXPLANATION);
  await first.user.click(sendButton());
  const declined = await screen.findByRole('alert', {}, LOAD);
  expect(declined).toHaveTextContent(TEACH_FIRST_YEAR_REFUSED);
  expect(within(declined).getByRole('button', { name: 'Try again' })).toHaveFocus();
  expect(explanationBox()).toHaveValue(EXPLANATION);
  await first.user.click(within(declined).getByRole('button', { name: 'Try again' }));
  await firstYear();
  // The reading could not be had: focus on Try again, and Move on beside it goes back to the map.
  await answer(first.user);
  const failed = await screen.findByRole('alert', {}, LOAD);
  expect(failed).toHaveTextContent(COULD_NOT_ASSESS);
  expect(within(failed).getByRole('button', { name: 'Try again' })).toHaveFocus();
  await first.user.click(within(failed).getByRole('button', { name: 'Move on' }));
  expect(first.onDone).toHaveBeenCalledTimes(1);
});

test('an explanation that is the card\'s own "when to use" and "when not", pasted whole, earns nothing and says why', async () => {
  const card = content.habit(HABIT);
  const explanation = `${card.when_to_use[0]}. ${card.when_not[0]}.`;
  const inside = (s: string) => s.split(' ').slice(1, 6).join(' ');
  const { user } = await teach([year(), read(reading({ when: part(inside(card.when_to_use[0])), when_not: part(inside(card.when_not[0])) }))]);
  await explain(user, explanation);
  await answer(user);
  expect(await screen.findByText(TEACH_CARD_WORDS, {}, LOAD)).toBeInTheDocument();
  expect(screen.getByText(TEACH_WHEN_MISSING)).toBeInTheDocument();
  expect(screen.getByText(TEACH_WHEN_NOT_MISSING)).toBeInTheDocument();
  expect(screen.queryByText(TEACH_CREDITED)).toBeNull();
  await waitFor(async () => expect((await recordOf())!.teachBacks).toHaveLength(1));
  const r = (await recordOf())!;
  expect(r.state).toBe('repeated');
  expect(r.teachBacks![0]).toMatchObject({ taught: false, cardWords: true, explanation });
});

test('Change provider on teach-back keeps the explanation as typed, and sends nothing', async () => {
  await store.saveHabits([repeated()]);
  const provider = new ScriptedProvider([]);
  const { user } = await app(provider);
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  const panel = await toPanel(user, HABIT, STATE_NAME.repeated);
  await user.click(within(panel).getByRole('button', { name: TEACH_OFFER }));
  await screen.findByRole('heading', { name: NAME }, LOAD);
  await user.click(explanationBox());
  await user.paste(EXPLANATION);
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' }, LOAD);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: NAME }, LOAD);
  expect(explanationBox()).toHaveValue(EXPLANATION);
  expect(provider.calls).toHaveLength(0);
});

test('when the provider cannot be read, Teach it back says the settings could not be read', async () => {
  await store.saveHabits([repeated()]);
  const { user, providerFor } = await app(new ScriptedProvider([]));
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  const panel = await toPanel(user, HABIT, STATE_NAME.repeated);
  providerFor.mockRejectedValue(new Error('settings unreadable'));
  await user.click(within(panel).getByRole('button', { name: TEACH_OFFER }));
  expect(await screen.findByRole('alert', {}, LOAD)).toHaveTextContent(SETTINGS_UNREADABLE);
});

// I2, the lead's ruling: M49 promises a teach-back from the map, so it is followed only where the records are saved. The property:
// from the finished view, M49 opens the map at its habit, which shows Repeated, and its panel offers Teach it back (M31).
test('from the finished view, M49 opens the map at its habit, Repeated, and its panel offers teach-back', async () => {
  const base = at('reflect', 'guided', 'reflect-finished');
  const points = base.points.map((p, i) => (i === 0 ? p : { ...p, outcome: 'unaided' as const, help: [] }));
  const state: SessionState = { ...base, points, narrative: 'The session, told.' };
  const p1 = friday.points[1].habit;
  const name1 = content.habit(p1).name;
  // Practiced on another scenario: this session makes it Repeated, once it is finished.
  await store.saveHabits([{ habit: p1, state: 'practised', evidence: [{ sessionId: 'old', scenarioId: 'other', at: 1, outcome: 'unaided', help: [], quote: '' }] }] as HabitRecord[]);
  await store.saveSession(state);
  const { user } = await app(new ScriptedProvider([]));
  // The session at Reflect, finished by Done for now: its records are written, and Home's Past sessions lists it.
  await user.click(await screen.findByRole('button', { name: /Pick up where you left off/ }, LOAD));
  await screen.findByText(REFLECT_NOW_REPEATED(name1), {}, LOAD);
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  const list = await screen.findByRole('list', { name: PAST_SESSIONS_HEADING }, LOAD);
  await user.click(within(list).getByRole('button', { name: new RegExp(friday.title) }));
  await screen.findByRole('heading', { level: 2, name: `Scenario: ${friday.title}` }, LOAD);
  // M49 on the finished view is the link.
  await user.click(screen.getByRole('button', { name: REFLECT_NOW_REPEATED(name1) }));
  await screen.findByRole('group', { name: /^Habit map:/ }, LOAD);
  const place = screen.getByRole('button', { name: `${name1}, ${STATE_NAME.repeated}` });
  await waitFor(() => expect(place).toHaveFocus(), LOAD);
  await user.click(place);
  const panel = await screen.findByRole('dialog', { name: name1 }, LOAD);
  expect(within(panel).getByRole('button', { name: TEACH_OFFER })).toBeInTheDocument();
  expect(within(panel).queryByText(TEACH_NOT_YET_OPEN)).toBeNull();
}, 20000);

test("from an own scenario's finished view, M49 opens the map at its habit, Repeated, and its panel offers teach-back", async () => {
  // An own session moves habit records as a written one does: here its first point, done unaided, makes a habit Practiced elsewhere
  // Repeated once the session is finished.
  const own = ownScenario();
  const base = ownAt('reflect', own, 'own-finished');
  const state: SessionState = { ...base, points: base.points.map((p) => ({ ...p, outcome: 'unaided' as const, help: [] })), narrative: 'The session, told.' };
  const h = own.points[0].habit;
  const name = content.habit(h).name;
  await store.saveScenario(own);
  await store.saveHabits([{ habit: h, state: 'practised', evidence: [{ sessionId: 'old', scenarioId: 'other', at: 1, outcome: 'unaided', help: [], quote: '' }] }] as HabitRecord[]);
  await store.saveSession(state);
  const { user } = await app(new ScriptedProvider([]));
  await user.click(await screen.findByRole('button', { name: /Pick up where you left off/ }, LOAD));
  await screen.findByText(REFLECT_NOW_REPEATED(name), {}, LOAD);
  expect(screen.queryByRole('button', { name: REFLECT_NOW_REPEATED(name) })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  await user.click(await screen.findByRole('button', { name: `Open ${own.title}` }, LOAD));
  await screen.findByRole('heading', { level: 2, name: `Scenario: ${own.title}` }, LOAD);
  await user.click(screen.getByRole('button', { name: REFLECT_NOW_REPEATED(name) }));
  await screen.findByRole('group', { name: /^Habit map:/ }, LOAD);
  const place = screen.getByRole('button', { name: `${name}, ${STATE_NAME.repeated}` });
  await waitFor(() => expect(place).toHaveFocus(), LOAD);
  await user.click(place);
  const panel = await screen.findByRole('dialog', { name }, LOAD);
  expect(within(panel).getByRole('button', { name: TEACH_OFFER })).toBeInTheDocument();
  expect(within(panel).queryByText(TEACH_NOT_YET_OPEN)).toBeNull();
}, 20000);
