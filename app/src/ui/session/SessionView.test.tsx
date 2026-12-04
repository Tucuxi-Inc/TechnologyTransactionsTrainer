import 'fake-indexeddb/auto';
import { COULD_NOT_WORK_OUT, LOCAL_MODEL_FACT, STRUGGLING } from '@/ui/failures';
import { lateAskLabel } from './SessionPanel';
import { ALREADY_ASKED } from './FrameStage';
import { RECOMMENDATION_NOTE } from '@/legal/provider-notice';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import type { Content } from '@/content/load';
import { catalogOf } from '@/content/catalog';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import { ADVISE_COUNT, ADVISE_LONG_LINE, ADVISE_LONG_LINE_CHARS } from '@/engine/advise-length';
import { rawTestContent } from '@/test-content';
import { nextPoint, PAUSE_LINE, pressHelp } from '@/engine/analyse';
import type { DeviceRead } from '@/engine/device-read';
import type { HabitRecord } from '@/engine/progress';
import { NO_FACT_REPLY, type SessionState } from '@/engine/session';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { ownAt, ownScenario } from '@/engine/own/own-test-kit';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import { SAMPLE_STANDING } from '@/ui/firstrun/SampleSession';
import { CARDS_FAILED, CARDS_UNUSABLE, CARDS_UNUSABLE_DETAIL, GETTING_READY, SessionView } from './SessionView';
import { sameTicks } from './AnalyseStage';
import { ProblemLine } from './parts';
import { NO_NOTE_LINE } from '@/ui/own/OwnReflect';
import { FINISH_WAIT_MS } from './useSession';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { assembleScenario, colleagueFor, situationFrom, type SituationReply } from '@/engine/generate';
import { REASON, type GeneratePlan } from '@/engine/picker';
import type { DraftStart } from './Drafting';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ALSO_RESTS_ON, withFact, WOULD_HAVE_TOLD } from '@/ui/copy-batch-3';
import { content, s, card, crit, shown, COULD_NOT, STANDING, STANDING_DRAFT, REFLECT_HEADING, READ_BACK, routeTable, movedList, moved, HELP, firstWords, read, HIT, HIT_WITH_NUMBER, MISS, ack, unusable, store, at, mount, narrativeSettled, saved, answerBox, mentorTexts, expectHelpButtons, send, ACKS, NOTE, VARIANT, NARRATIVE, driveFullSession, freshStore, focusWatch, whole } from './session-test-kit';

const motionCss = readFileSync(resolve(process.cwd(), 'src/ui/motion.css'), 'utf8');

beforeEach(async () => {
  await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

test('a full guided session reaches Reflect and saves outcomes', async () => {
  const { user, onExit } = await driveFullSession();
  expect(screen.getByText(STANDING_DRAFT)).toBeInTheDocument();
  expect(screen.queryByText(STANDING)).toBeNull();
  // Practiced: unaided, or one nudge; the habit that needed showing was met. What moved on the map
  // says so in place of the chips, and none of it is on the lantern.
  expect(moved()).toEqual([
    'Who else is affected: now on your map at Practiced',
    'Why now: now on your map at Met',
    'Offer a yes-if: now on your map at Practiced',
  ]);
  expect(screen.queryByRole('list', { name: "Habits you've practiced" })).toBeNull();
  expect(screen.queryByRole('list', { name: 'Habits you met' })).toBeNull();
  for (const li of within(movedList()).getAllByRole('listitem')) expect(li.outerHTML).not.toContain('lantern');
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));

  const st = await saved();
  expect(st.stage).toBe('done');
  expect(st.points.map((p) => p.outcome)).toEqual(['unaided', 'shown', 'with_help']);
  expect(st.points[2].help).toEqual(['nudge']);
  expect(st.asked.map((a) => a.fact)).toEqual(['f-who', 'f-what', 'f-why']);
  expect(st.notes).toEqual([NOTE]);
  expect(st.variantNote).toBe(VARIANT);
  const habits = await store.getHabits<HabitRecord>();
  const state = (h: string) => habits.find((r) => r.habit === h)?.state;
  expect(state('who-else-is-affected')).toBe('practised');
  expect(state('why-now')).toBe('met');
  expect(state('offer-a-yes-if')).toBe('practised');
});

test('no mentor text contains "wrong" or generic praise', async () => {
  const { seen } = await driveFullSession();
  expect(seen.length).toBeGreaterThan(8);
  for (const text of seen) {
    expect(text).not.toMatch(/\bwrong\b|\bincorrect\b|great job|good thinking|well done|nice work|excellent|perfect/i);
  }
});

test('habits are applied once, only when the session finishes', async () => {
  const getHabits = vi.spyOn(store, 'getHabits');
  const saveHabits = vi.spyOn(store, 'saveHabits');
  const { user, onExit } = await mount(at('reflect'));
  expect(saveHabits).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  await waitFor(() => expect(onExit).toHaveBeenCalled());
  expect(saveHabits).toHaveBeenCalledTimes(1);
  const records = saveHabits.mock.calls[0][0] as HabitRecord[];
  for (const r of records) expect(r.evidence.filter((e) => e.sessionId === 'sess')).toHaveLength(1);
  expect(getHabits.mock.calls.length).toBeGreaterThanOrEqual(1);
});

describe("a finished session's kept cards", () => {
  // Q2 (the lead, 2026-11-27), reversing M2's Task 16 ruling: a finished session keeps its copy, so its finished view opens offline.
  test('a finished session keeps its card copy, and erase removes it', async () => {
    const { user, onExit } = await mount(at('reflect'));
    // Kept as it opened.
    await waitFor(async () => expect((await store.getCardCopy('sess'))?.length).toBeGreaterThan(0));
    const kept = await store.getCardCopy('sess');
    const drop = vi.spyOn(store, 'deleteCardCopy');
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalled());
    expect((await saved()).stage).toBe('done');
    // Settled, and past any write still under way: the copy is there, as it was, and nothing asked for it to go.
    await new Promise((r) => setTimeout(r, 100));
    expect(await store.getCardCopy('sess')).toEqual(kept);
    expect(drop).not.toHaveBeenCalled();
    await store.eraseAll();
    expect(await store.getCardCopy('sess')).toBeUndefined();
  });

  test('a copy still being written when the session finishes lands, and stays', async () => {
    // Every copy write takes 600 ms: the one begun as the session opens is still under way when Done for now is pressed.
    const write = store.saveCardCopy.bind(store);
    const slow = vi.spyOn(store, 'saveCardCopy').mockImplementation(async (id, cards) => {
      await new Promise((r) => setTimeout(r, 600));
      return write(id, cards);
    });
    const { user, onExit } = await mount(at('reflect'));
    expect(slow).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalled(), { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 700));
    expect((await saved()).stage).toBe('done');
    expect((await store.getCardCopy('sess'))?.length).toBeGreaterThan(0);
    slow.mockRestore();
  });

  test('when the finished session cannot be saved its copy stays: the session is still unfinished in the store', async () => {
    const { user } = await mount(at('reflect'));
    await waitFor(async () => expect((await store.getCardCopy('sess'))?.length).toBeGreaterThan(0));
    const kept = await store.getCardCopy('sess');
    const saveSession = store.saveSession.bind(store);
    const failing = vi.spyOn(store, 'saveSession').mockImplementation(async (s, o) => {
      if (s.stage === 'done') throw new Error('disk full');
      return saveSession(s, o);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(failing.mock.calls.some(([s]) => s.stage === 'done')).toBe(true));
    // Settled: the finish is over (its save failed) and nothing more is pending.
    await new Promise((r) => setTimeout(r, 100));
    expect((await saved()).stage).toBe('reflect');
    expect(await store.getCardCopy('sess')).toEqual(kept);
    failing.mockRestore();
    warn.mockRestore();
  });

  test("on the learner's own scenario they stay when it finishes: its finished view reads them", async () => {
    await store.saveScenario(ownScenario());
    const { user, onExit } = await mount(ownAt('reflect', ownScenario(), 'own-done'), [{ purpose: 'reflect_narrative', reply: 'Strongest on who carries the exit.' }]);
    await waitFor(async () => expect((await store.getCardCopy('own-done'))?.length).toBeGreaterThan(0));
    const kept = await store.getCardCopy('own-done');
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalled());
    await waitFor(async () => expect((await saved('own-done')).stage).toBe('done'));
    expect(await store.getCardCopy('own-done')).toEqual(kept);
  });
});

test('the help buttons are present in Analyse before and after every turn', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const scripted = new ScriptedProvider([read(HIT, 'Support and finance.'), ack('You found the people who carry it after the sale.')]);
  const slow: Provider = {
    id: 'scripted',
    model: 'scripted',
    listModels: () => scripted.listModels(),
    structured: async (req) => {
      await gate;
      return scripted.structured(req);
    },
    text: (req) => scripted.text(req),
  };
  const { user } = await mount(at('analyse'), [], slow);
  expectHelpButtons(true);
  await user.click(screen.getByRole('button', { name: 'Nudge me' }));
  expect(screen.getByText(crit(0).nudge)).toBeInTheDocument();
  expectHelpButtons(true);
  await send(user, 'Support and finance.');
  expectHelpButtons(false);
  release();
  expect(await screen.findByText(shown('You found the people who carry it after the sale.', 0))).toBeInTheDocument();
  expectHelpButtons(false); // the point is done: present, but nothing left to help with
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expectHelpButtons(true);
  await user.click(screen.getByRole('button', { name: "I'm not sure" }));
  expectHelpButtons(true);
  await user.click(screen.getByRole('button', { name: 'Show me' }));
  expectHelpButtons(false);
});

test('while the mentor is reading an answer, every Analyse control is disabled', async () => {
  const never: Provider = {
    id: 'scripted',
    model: 'scripted',
    listModels: async () => ({ ok: true, value: [] }),
    structured: () => new Promise(() => {}),
    text: () => new Promise(() => {}),
  };
  const { user } = await mount(at('analyse'), [], never);
  await send(user, 'Support and finance.');
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  expect(screen.getByRole('button', { name: "I'm not sure" })).toBeDisabled();
  expectHelpButtons(false);
  expect(answerBox()).toBeDisabled();
  expect(screen.getByText('Support and finance.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Done for now' })).toBeEnabled();
});

test('Send is disabled for an empty or whitespace answer, and typing stops at 1500 characters', async () => {
  const { user } = await mount(at('analyse'));
  const sendButton = screen.getByRole('button', { name: 'Send' });
  expect(sendButton).toBeDisabled();
  expect(screen.getByText('0 / 1500')).toBeInTheDocument();
  await user.type(answerBox(), '   \n  ');
  expect(sendButton).toBeDisabled();
  await user.click(sendButton);
  expect((await saved()).points[0].turns).toHaveLength(1);
  await user.clear(answerBox());
  await user.click(answerBox());
  await user.paste('x'.repeat(1600));
  expect((answerBox() as HTMLTextAreaElement).value).toHaveLength(1500);
  expect(screen.getByText('1500 / 1500')).toBeInTheDocument();
  await user.type(answerBox(), 'y');
  expect((answerBox() as HTMLTextAreaElement).value).toHaveLength(1500);
  expect(sendButton).toBeEnabled();
});

test('the draft and the changed-fact reply are capped with a counter and refuse whitespace', async () => {
  const { user } = await mount(at('advise'));
  const draft = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  await user.type(draft, '  ');
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  await user.click(draft);
  await user.paste('z'.repeat(1600));
  expect((draft as HTMLTextAreaElement).value).toHaveLength(1500);
  expect(screen.getByText('1500 / 1500')).toBeInTheDocument();
});

test('after two follow-ups the reveal appears and the next point begins', async () => {
  const { user } = await mount(at('analyse'), [read(MISS, 'Sales.'), read(MISS, 'Still sales.'), read(MISS, 'Marketing.')]);
  await send(user, 'Sales.');
  expect(await screen.findByText(crit(0).nudge)).toBeInTheDocument();
  await send(user, 'Still sales.');
  expect(await screen.findByText(crit(0).smaller_steps[0])).toBeInTheDocument();
  expect(screen.queryByText(s.points[0].reveal, { exact: false })).toBeNull();
  await send(user, 'Marketing.');
  expect(await screen.findByText(s.points[0].reveal, { exact: false })).toBeInTheDocument();
  expect((await saved()).points[0]).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
  expect(screen.getByText('Point 1 of 3')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText(s.points[1].question)).toBeInTheDocument();
  expect(screen.getByText('Point 2 of 3')).toBeInTheDocument();
  expect(screen.queryByText(s.points[0].reveal, { exact: false })).toBeNull();
});

test('an unusable reading shows the could-not-assess line and Try again repeats the same step', async () => {
  const { user, provider } = await mount(at('analyse'), [unusable, unusable, unusable, read(HIT, 'Support and finance.'), ack('You found who carries it.')]);
  await send(user, 'Support and finance.');
  expect(await screen.findByText(COULD_NOT)).toBeVisible();
  expect(answerBox()).toHaveValue('Support and finance.');
  expect((await saved()).points[0]).toMatchObject({ done: false, outcome: null, followUps: 0, pending: false });
  expect(screen.queryByText(crit(0).nudge)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(shown('You found who carries it.', 0))).toBeInTheDocument();
  expect(screen.queryByText(COULD_NOT)).toBeNull();
  const reads = provider.calls.filter((c) => c.purpose === 'read_answer');
  expect(reads).toHaveLength(4);
  for (const r of reads) expect(r.user).toContain('Support and finance.');
  expect((await saved()).points[0]).toMatchObject({ done: true, outcome: 'unaided' });
});

test('Move on after could-not-assess closes the point with no outcome and opens the next', async () => {
  const { user } = await mount(at('analyse'), [unusable, unusable, unusable]);
  await send(user, 'Support and finance.');
  await screen.findByText(COULD_NOT);
  await user.click(screen.getByRole('button', { name: 'Move on' }));
  expect(await screen.findByText(s.points[1].question)).toBeInTheDocument();
  expect(screen.queryByText(COULD_NOT)).toBeNull();
  const st = await saved();
  expect(st.points[0]).toMatchObject({ done: true, outcome: null });
  expect(st.points[0].turns.some((t) => t.kind === 'reveal')).toBe(false);
});

test('a rate-limit failure keeps the learner’s text in the box', async () => {
  const { user } = await mount(at('analyse'), [
    { purpose: 'read_answer', reply: { fail: 'rate_limit' } },
    read(HIT, 'Support and finance.'),
    ack('You found who carries it.'),
  ]);
  await send(user, 'Support and finance.');
  expect(await screen.findByText('The provider is limiting requests right now. Wait a moment and try again.')).toBeInTheDocument();
  expect(answerBox()).toHaveValue('Support and finance.');
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(shown('You found who carries it.', 0))).toBeInTheDocument();
});

test('after a rate limit the session is as it was, and Try again sends the same words', async () => {
  const { user, provider } = await mount(at('analyse'), [
    { purpose: 'read_answer', reply: { fail: 'rate_limit' } },
    read(HIT, 'Support and finance.'),
    ack('You found who carries it.'),
  ]);
  const before = await saved();
  await send(user, 'Support and finance.');
  expect(await screen.findByRole('alert')).toHaveTextContent('The provider is limiting requests right now. Wait a moment and try again.');
  // Nothing was marked: the stored session is the one from before the call, and what is shown is its point unchanged.
  await waitFor(async () => expect((await saved()).points).toEqual(before.points));
  expect(screen.queryByText(crit(0).nudge)).toBeNull();
  expect(answerBox()).toHaveValue('Support and finance.');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(shown('You found who carries it.', 0))).toBeInTheDocument();
  const reads = provider.calls.filter((c) => c.purpose === 'read_answer');
  expect(reads).toHaveLength(2);
  expect(reads[1].user).toBe(reads[0].user);
  expect(reads[0].user).toContain('Support and finance.');
});

describe('two unusable replies running: the model is struggling', () => {
  const line = () => screen.getByRole('alert');
  /** The alert's sentences, in the order shown. */
  const said = () => [...line().querySelectorAll('p')].map((p) => p.textContent);
  const SCRIPTED_HIT = read(HIT, 'Support and finance.');
  const RATE_LIMITED = 'The provider is limiting requests right now. Wait a moment and try again.';

  test('two could-not-assess results in a row raise the struggling line with the capability note', async () => {
    const { user } = await mount(at('analyse'), [unusable, unusable, unusable, unusable, unusable, unusable]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    // One alone is not a run.
    expect(screen.queryByText(STRUGGLING)).toBeNull();
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    // Under the line's own sentence, with the note beside the recommendation, and each said once.
    expect(said()).toEqual([COULD_NOT, STRUGGLING, RECOMMENDATION_NOTE]);
    expect(screen.getAllByText(STRUGGLING)).toHaveLength(1);
    expect(screen.getAllByText(RECOMMENDATION_NOTE)).toHaveLength(1);
  });

  test('one success clears it', async () => {
    const { user } = await mount(at('analyse'), [
      unusable, unusable, unusable, unusable, unusable, unusable,
      SCRIPTED_HIT, ack('You found who carries it.'),
      unusable, unusable, unusable,
    ]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(shown('You found who carries it.', 0))).toBeInTheDocument();
    expect(screen.queryByText(STRUGGLING)).toBeNull();
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
    // The run starts again from nothing: one could-not-assess after the success is one, not a third.
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await send(user, 'Who pays.');
    await screen.findByText(COULD_NOT);
    expect(screen.queryByText(STRUGGLING)).toBeNull();
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
  });

  test('a failure of another kind between two could-not-assess results breaks the run', async () => {
    const { user } = await mount(at('analyse'), [
      unusable, unusable, unusable,
      { purpose: 'read_answer', reply: { fail: 'rate_limit' } },
      unusable, unusable, unusable,
    ]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('The provider is limiting requests right now. Wait a moment and try again.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(COULD_NOT);
    expect(screen.queryByText(STRUGGLING)).toBeNull();
  });

  test('a failure of another kind does not carry the line, nor lower it: the next could-not-assess carries it at once', async () => {
    const { user } = await mount(at('analyse'), [
      unusable, unusable, unusable, unusable, unusable, unusable,
      { purpose: 'read_answer', reply: { fail: 'rate_limit' } },
      unusable, unusable, unusable,
    ]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(RATE_LIMITED);
    // A rate limit is its own situation (ruling R-M2-3): its line says only its own sentence.
    expect(said()).toEqual([RATE_LIMITED]);
    // Still up: one could-not-assess after it, the first of a new run, carries the line.
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(COULD_NOT);
    expect(said()).toEqual([COULD_NOT, STRUGGLING, RECOMMENDATION_NOTE]);
  });

  test('a call that ends cancelled neither breaks the run nor counts in it', async () => {
    const { user } = await mount(at('analyse'), [
      unusable, unusable, unusable,
      { purpose: 'read_answer', reply: { fail: 'cancelled' } },
      unusable, unusable, unusable,
      { purpose: 'read_answer', reply: { fail: 'cancelled' } },
      { purpose: 'read_answer', reply: { fail: 'rate_limit' } },
      unusable, unusable, unusable,
    ]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    // A cancelled call says nothing; the answer is still in the box to send again.
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(STRUGGLING);
    // Up, a cancelled call does not lower it. The rate limit after it breaks the run, so the could-not-assess after that is
    // the first of a new one: it carries the line only because the line is still up.
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(RATE_LIMITED);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(COULD_NOT);
    expect(said()).toEqual([COULD_NOT, STRUGGLING, RECOMMENDATION_NOTE]);
  });

  test('in an own session’s Reflect, two changed-fact notes that could not be had raise the line under the stage’s own sentence', async () => {
    await store.saveScenario(ownScenario());
    const bad: ScriptEntry = { purpose: 'variant', reply: { nonsense: true } };
    const { user } = await mount(ownAt('reflect', ownScenario(), 'own-struggling'), [
      { purpose: 'reflect_narrative', reply: 'Strongest on who carries the exit.' },
      bad, bad, bad, bad, bad, bad,
    ]);
    await user.type(screen.getByRole('textbox', { name: 'Your reply to the hypothetical' }), 'I would ask about timing.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(NO_NOTE_LINE);
    expect(screen.queryByText(STRUGGLING)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    // The stage's sentence is unchanged; the struggling lines go under it.
    expect(said()).toEqual([NO_NOTE_LINE, STRUGGLING, RECOMMENDATION_NOTE]);
  });

  test('Reflect’s narrative neither counts nor lowers: raised in Advise, the line is still up after it', async () => {
    const draftBad: ScriptEntry = { purpose: 'draft_note', reply: { nonsense: true } };
    const variantBad: ScriptEntry = { purpose: 'variant', reply: { nonsense: true } };
    const { user, provider } = await mount(at('analyse'), [
      read(HIT, 'Support takes the first call and finance pays.', ['who-else-is-affected']),
      ack(ACKS[0]),
      draftBad, draftBad, draftBad, draftBad, draftBad, draftBad,
      { purpose: 'reflect_narrative', reply: NARRATIVE },
      variantBad, variantBad, variantBad,
    ]);
    // A point credited on the learner's words, so the narrative is asked for; the other two shown.
    await send(user, 'Support takes the first call and finance pays.');
    await screen.findByText(shown(ACKS[0], 0));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    for (const _ of [1, 2]) {
      for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: "I'm not sure" }));
      await user.click(screen.getByRole('button', { name: 'Next' }));
    }
    await user.type(await screen.findByRole('textbox', { name: 'Your reply to Dana' }), 'Short answer: yes, at a stated cap.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    await user.click(screen.getByRole('button', { name: 'Move on' }));
    await narrativeSettled();
    // The narrative was asked for, and answered.
    expect(provider.calls.some((c) => c.purpose === 'reflect_narrative')).toBe(true);
    expect(await screen.findByText(NARRATIVE)).toBeInTheDocument();
    // One could-not-assess after it carries the line: it was not lowered.
    await user.type(screen.getByRole('textbox', { name: 'Your answer to the changed fact' }), 'No. Patient records change the risk.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(COULD_NOT);
    expect(said()).toEqual([COULD_NOT, STRUGGLING, RECOMMENDATION_NOTE]);
  });

  test('a call that made no request of the provider neither counts nor lowers: a typed "I\'m not sure"', async () => {
    const { user, provider } = await mount(at('analyse'), [unusable, unusable, unusable, unusable, unusable, unusable, unusable, unusable, unusable]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    const asked = provider.calls.length;
    // Typed, "I'm not sure" is the button: settled through the call, with no request made.
    await user.clear(answerBox());
    await send(user, "I'm not sure");
    await screen.findByText(crit(0).nudge);
    expect(provider.calls).toHaveLength(asked);
    // The line was not lowered: one could-not-assess after it carries it.
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    expect(said()).toEqual([COULD_NOT, STRUGGLING, RECOMMENDATION_NOTE]);
  });

  test('a line whose own sentence is already the struggling one does not say it twice, and still adds the note', () => {
    render(<ProblemLine problem={{ kind: 'failure', reason: 'unusable', message: STRUGGLING, struggling: true }} onRetry={() => {}} />);
    expect(said()).toEqual([STRUGGLING, RECOMMENDATION_NOTE]);
  });

  test('in Frame, two questions that could not be worked out raise it under Frame’s own sentence', async () => {
    const bad: ScriptEntry = { purpose: 'match_fact', reply: { nonsense: true } };
    const { user } = await mount(at('frame'), [bad, bad, bad, bad, bad, bad]);
    await user.type(screen.getByRole('textbox', { name: 'Your own question' }), 'Who signs off on risk?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await screen.findByText(COULD_NOT_WORK_OUT);
    expect(screen.queryByText(STRUGGLING)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    expect(said()).toEqual([COULD_NOT_WORK_OUT, STRUGGLING, RECOMMENDATION_NOTE]);
  });
});

test('a failure in Frame and in Advise is a plain sentence with Try again, and the text stays', async () => {
  const { user } = await mount(at('frame'), [{ purpose: 'match_fact', reply: { fail: 'network' } }]);
  const own = screen.getByRole('textbox', { name: 'Your own question' });
  await user.type(own, 'Who signs off on risk?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  expect(await screen.findByText(/Ollama isn't answering this page/)).toBeInTheDocument();
  expect(own).toHaveValue('Who signs off on risk?');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('remounting with the same sessionId resumes at the same point and follow-up count', async () => {
  const st = nextPoint(pressHelp(at('analyse'), content, 'show', 4), content, 5);
  const first = await mount(st);
  await first.user.click(screen.getByRole('button', { name: 'Nudge me' }));
  expect(screen.getByText(crit(1).nudge)).toBeInTheDocument();
  await waitFor(async () => expect((await saved()).points[1].followUps).toBe(1));
  first.view.unmount();

  const second = await mount(await saved());
  expect(screen.getByText('Point 2 of 3')).toBeInTheDocument();
  expect(screen.getByText(crit(1).nudge)).toBeInTheDocument();
  await second.user.click(screen.getByRole('button', { name: "I'm not sure" }));
  expect(screen.getByText(crit(1).smaller_steps[0])).toBeInTheDocument();
  await waitFor(async () => expect((await saved()).points[1]).toMatchObject({ followUps: 2, help: ['nudge', 'smaller'] }));
});

test('a session saved mid-call accepts input again after a reload', async () => {
  const st = at('analyse');
  const pending = { ...st, points: st.points.map((p, i) => (i === 0 ? { ...p, pending: true } : p)) };
  const { user } = await mount(pending, [read(HIT, 'Support and finance.'), ack('You found who carries it.')]);
  await user.type(answerBox(), 'Support and finance.');
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  expect(screen.getByRole('button', { name: "I'm not sure" })).toBeEnabled();
  expectHelpButtons(true);
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(shown('You found who carries it.', 0))).toBeInTheDocument();
});

test('Done for now is on every stage and returns Home with the session saved', async () => {
  for (const stage of ['frame', 'analyse', 'advise', 'reflect'] as const) {
    const { user, onExit, view } = await mount(at(stage, 'guided', `s-${stage}`));
    expect(view.container.textContent).not.toMatch(/nothing leaves|stays on this computer/i);
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    const st = (await store.getSession<SessionState>(`s-${stage}`))!;
    expect(st.stage).toBe(stage === 'reflect' ? 'done' : stage);
    view.unmount();
  }
});

test('the colleague is labelled (simulated), and the fuller brief shows at Guided only', async () => {
  const g = await mount(at('frame'));
  const ask = screen.getByText(whole(s.ask.text)).closest('[data-speaker="colleague"]') as HTMLElement;
  expect(within(ask).getByText('(simulated)')).toBeInTheDocument();
  expect(within(ask).getByText(/Dana, VP Sales/)).toBeInTheDocument();
  expect(screen.getByText(whole(s.brief))).toBeInTheDocument();
  await g.user.click(screen.getByRole('button', { name: /Why Friday\?/ }));
  const reply = screen.getByText(s.facts.find((f) => f.id === 'f-why')!.text).closest('[data-speaker="colleague"]') as HTMLElement;
  expect(within(reply).getByText('(simulated)')).toBeInTheDocument();
  g.view.unmount();

  await mount(at('frame', 'supported', 'sup'));
  expect(screen.getByText(whole(s.ask.text))).toBeInTheDocument();
  expect(screen.queryByText(whole(s.brief))).toBeNull();
  expect(screen.queryByText(s.brief)).toBeNull();
});

test('suggestions are tagged with their question word, and asking is disabled while an own question is matched', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const scripted = new ScriptedProvider([{ purpose: 'match_fact', reply: { fact: null } }]);
  const slow: Provider = {
    id: 'scripted',
    model: 'scripted',
    listModels: () => scripted.listModels(),
    structured: async (req) => {
      await gate;
      return scripted.structured(req);
    },
    text: (req) => scripted.text(req),
  };
  const { user } = await mount(at('frame'), [], slow);
  const who = screen.getByRole('button', { name: /Who else is affected/ });
  expect(within(who).getByText('who')).toBeInTheDocument();
  await user.type(screen.getByRole('textbox', { name: 'Your own question' }), 'Which law governs?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  expect(who).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
  release();
  expect(await screen.findByText("I don't know. You'd need to ask someone else.")).toBeInTheDocument();
  expect(who).toBeEnabled();
  expect(screen.getByText('2 questions left')).toBeInTheDocument();
});

test('sentence starters appear at Guided and not at Supported', async () => {
  const g = await mount(at('advise'));
  for (const label of ["Short answer:", "What I'd offer them:", 'What I need from you:']) {
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
  }
  await g.user.click(screen.getByRole('button', { name: 'Short answer:' }));
  await g.user.click(screen.getByRole('button', { name: "What I'd offer them:" }));
  expect(screen.getByRole('textbox', { name: 'Your reply to Dana' })).toHaveValue("Short answer: \nWhat I'd offer them: ");
  g.view.unmount();

  await mount(at('advise', 'supported', 'sup'));
  expect(screen.getByRole('textbox', { name: 'Your reply to Dana' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Short answer:' })).toBeNull();
  expect(screen.queryByRole('button', { name: "What I'd offer them:" })).toBeNull();
});

test('a revise whose call failed has not spent the revision: after a reload, Revise is available for that text (review I1)', async () => {
  const { user, view } = await mount(at('advise'), [
    { purpose: 'draft_note', reply: { note: 'First note.' } },
    { purpose: 'draft_note', reply: { fail: 'rate_limit' } },
  ]);
  const draft = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  await user.type(draft, '  Hi Dana, yes if.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('First note.');
  await user.type(draft, ' Revised.');
  await user.click(screen.getByRole('button', { name: 'Revise' }));
  await waitFor(async () => expect((await saved()).draft).toBe('  Hi Dana, yes if. Revised.'));
  expect((await saved()).notes).toHaveLength(1);
  view.unmount();
  // Reloaded: no problem line, the revised text in the box, and Revise available for it. Leading space alone is still no change.
  const again = await mount(await saved(), [{ purpose: 'draft_note', reply: { note: 'Second note.' } }]);
  const revise = screen.getByRole('button', { name: 'Revise' });
  expect(revise).toBeEnabled();
  const box = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  await again.user.clear(box);
  await again.user.type(box, 'Hi Dana, yes if.');
  expect(revise).toBeDisabled();
  await again.user.clear(box);
  await again.user.type(box, 'Hi Dana, yes if. Revised.');
  await again.user.click(revise);
  expect(await screen.findByText('Second note.')).toBeInTheDocument();
});

test('after a revise whose call failed, Try again is unavailable for the text the note was given on (review M4)', async () => {
  const { user, provider } = await mount(at('advise'), [
    { purpose: 'draft_note', reply: { note: 'First note.' } },
    { purpose: 'draft_note', reply: { fail: 'rate_limit' } },
    { purpose: 'draft_note', reply: { note: 'Second note.' } },
  ]);
  const draft = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  await user.type(draft, 'Hi Dana, yes if.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('First note.');
  await user.type(draft, ' Revised.');
  await user.click(screen.getByRole('button', { name: 'Revise' }));
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(retry).toBeEnabled();
  // Back to the text the note was given on: neither way spends the revision on it.
  await user.clear(draft);
  await user.type(draft, 'Hi Dana, yes if.');
  expect(retry).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Revise' })).toBeDisabled();
  await user.click(retry);
  expect(provider.calls.filter((c) => c.purpose === 'draft_note')).toHaveLength(2);
  await user.type(draft, ' Revised again.');
  expect(retry).toBeEnabled();
  await user.click(retry);
  expect(await screen.findByText('Second note.')).toBeInTheDocument();
});

test('Revise stays unavailable until the reply differs from the one sent, so the one revision is never spent on the same text', async () => {
  const { user, provider } = await mount(at('advise'), [
    { purpose: 'draft_note', reply: { note: 'First note.' } },
    { purpose: 'draft_note', reply: { note: 'Second note.' } },
  ]);
  const draft = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  await user.type(draft, 'Hi Dana, yes if.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('First note.');
  const revise = screen.getByRole('button', { name: 'Revise' });
  expect(revise).toBeDisabled();
  // Pressing it does nothing: no call, no note, the revision still to come.
  await user.click(revise);
  expect(provider.calls.filter((c) => c.purpose === 'draft_note')).toHaveLength(1);
  // Space added at either end is not a change (review M6: the start as well as the end).
  await user.type(draft, '  ');
  expect(revise).toBeDisabled();
  await user.clear(draft);
  await user.type(draft, '  Hi Dana, yes if.');
  expect(revise).toBeDisabled();
  await user.clear(draft);
  await user.type(draft, 'Hi Dana, yes if. Revised.');
  expect(revise).toBeEnabled();
  // Back to the text sent: unavailable again.
  await user.clear(draft);
  await user.type(draft, 'Hi Dana, yes if.');
  expect(revise).toBeDisabled();
  await user.type(draft, ' Revised.');
  await user.click(revise);
  expect(await screen.findByText('Second note.')).toBeInTheDocument();
  expect(provider.calls.filter((c) => c.purpose === 'draft_note')).toHaveLength(2);
});

test('Advise shows what Frame found, the note in italics, one Revise, then Continue', async () => {
  const st = { ...at('advise'), asked: [{ question: 'Why Friday?', fact: 'f-why', reply: s.facts[4].text }] };
  const { user } = await mount(st, [
    { purpose: 'draft_note', reply: { note: 'First note.' } },
    { purpose: 'draft_note', reply: { note: 'Second note.' } },
  ]);
  expect(within(screen.getByRole('list', { name: 'From your questions' })).getByText(s.facts[4].text)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  const draft = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  await user.type(draft, 'Hi Dana, yes if.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  const note = await screen.findByText('First note.');
  expect(note).toHaveStyle({ fontStyle: 'italic', fontFamily: 'var(--font-voice)' });
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  await user.type(draft, ' Revised.');
  await user.click(screen.getByRole('button', { name: 'Revise' }));
  expect(await screen.findByText('Second note.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Revise' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('table', { name: REFLECT_HEADING })).toBeInTheDocument();
  expect((await saved()).revised).toBe(true);
});

test('the counter follows the box and the long line appears once, in a polite region that stays', async () => {
  const { user } = await mount(at('advise'), [{ purpose: 'draft_note', reply: { note: 'A note.' } }]);
  const draft = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  const count = () => screen.getByTestId('advise-count');
  const longRegion = () => screen.getByTestId('advise-long');
  expect(count()).toHaveTextContent('');
  expect(screen.queryByText(ADVISE_LONG_LINE)).toBeNull();
  const region = longRegion();
  expect(region).toHaveAttribute('aria-live', 'polite');
  // The count is words, and is not itself announced on every keystroke.
  expect(count().closest('[aria-live]')).toBeNull();
  await user.type(draft, 'Yes. Not yet.');
  expect(count()).toHaveTextContent(ADVISE_COUNT(2));
  await user.type(draft, ' Ask me. I will. We can.');
  expect(count()).toHaveTextContent('5 sentences');
  expect(longRegion()).toHaveTextContent('');
  // The sixth sentence: the line appears, in the same region node.
  await user.type(draft, ' Soon.');
  expect(count()).toHaveTextContent('6 sentences');
  expect(longRegion()).toBe(region);
  expect(region).toHaveTextContent(ADVISE_LONG_LINE);
  // More typing leaves the region's text as it was (nothing to announce again).
  const before = region.textContent;
  await user.type(draft, ' More.');
  expect(longRegion()).toBe(region);
  expect(region.textContent).toBe(before);
  // The line goes when the draft is no longer long, and comes back when it is long again.
  await user.clear(draft);
  expect(region).toHaveTextContent('');
  expect(count()).toHaveTextContent('');
  await user.type(draft, `${'A'.repeat(600)}.`);
  expect(count()).toHaveTextContent('1 sentence');
  // Long by characters alone: the line does not say "five sentences or fewer".
  expect(region).toHaveTextContent(ADVISE_LONG_LINE_CHARS);
  expect(region).not.toHaveTextContent('five sentences');
  // A long reply is still sent, as written.
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('A note.')).toBeInTheDocument();
  expect((await saved()).draft).toBe(`${'A'.repeat(600)}.`);
});

test('under an empty box nothing takes room, the box is described by the count, and a reply already sent shows no long line', async () => {
  const { user } = await mount(at('advise'), [{ purpose: 'draft_note', reply: { note: 'One.' } }, { purpose: 'draft_note', reply: { note: 'Two.' } }]);
  const draft = screen.getByRole('textbox', { name: 'Your reply to Dana' });
  const count = screen.getByTestId('advise-count');
  const region = screen.getByTestId('advise-long');
  // Nothing in either, and neither carries a margin that would leave a blank band.
  expect(count.textContent).toBe('');
  expect(region.textContent).toBe('');
  expect(count.className).not.toMatch(/\bm[bt]-/);
  expect(region.className).not.toMatch(/\bm[bt]-/);
  expect(draft).toHaveAttribute('aria-describedby', count.id);
  expect(count.id).not.toBe('');
  const longReply = `${'Yes, we can sign it. '.repeat(7)}`.trim();
  await user.type(draft, longReply);
  expect(region).toHaveTextContent(ADVISE_LONG_LINE);
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('One.');
  // Revise takes a changed reply (finding (g)).
  await user.type(draft, ' Still yes.');
  await user.click(screen.getByRole('button', { name: 'Revise' }));
  await screen.findByText('Two.');
  // The box can take no more: the line about the reply goes.
  expect(screen.getByRole('textbox', { name: 'Your reply to Dana' })).toBeDisabled();
  expect(screen.getByTestId('advise-long').textContent).toBe('');
});

test('Reflect shows the route table, what moved on the map and the standing line', async () => {
  const st = { ...at('reflect'), asked: [{ question: 'Where does their data live?', fact: 'f-where', reply: s.facts[3].text }] };
  await mount(st);
  const table = routeTable();
  const rows = within(table).getAllByRole('row').slice(1);
  expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual([
    'What data do we hold for them?',
    'Who else is affected if we agree?',
    'Why Friday?',
    'How big is this deal?',
    'Where does their data live?',
  ]);
  expect(within(rows[4]).getByText('Asked')).toBeInTheDocument();
  expect(within(rows[0]).getByText('Missed')).toBeInTheDocument();
  expect(screen.getByText(/Suppose Northwind's account holds patient records/)).toBeInTheDocument();
  // Every point was shown, so none was practiced: all three were met.
  expect(moved()).toEqual(s.points.map((p) => `${content.habit(p.habit).name}: now on your map at Met`));
  expect(screen.queryByRole('list', { name: "Habits you've practiced" })).toBeNull();
  expect(screen.getByRole('heading', { name: REFLECT_HEADING, level: 3 })).toBeInTheDocument();
  expect(screen.queryByText(/beside the expert/)).toBeNull();
  expect(screen.getByText(STANDING_DRAFT)).toBeInTheDocument();
  expect(screen.queryByText(STANDING)).toBeNull();
});

test('with all content reviewed, the standing line speaks of reviewed habits, and the heading is the same', async () => {
  await store.saveSession(at('reflect'));
  const reviewed = { ...content, allReviewed: () => true };
  render(<SessionView store={store} catalog={catalogOf(reviewed)} provider={new ScriptedProvider([])} sessionId="sess" onExit={() => {}} />);
  expect(await screen.findByText(STANDING)).toBeInTheDocument();
  expect(screen.queryByText(STANDING_DRAFT)).toBeNull();
  expect(screen.getByRole('heading', { name: REFLECT_HEADING })).toBeInTheDocument();
});

test('an own question the scenario has nothing on gets no verdict word', async () => {
  const st = { ...at('reflect'), asked: [{ question: 'Who is their CFO?', fact: null, reply: 'x' }] };
  await mount(st);
  const row = within(routeTable()).getByText('Who is their CFO?').closest('tr')!;
  const cell = within(row).getAllByRole('cell')[2];
  expect(cell.textContent).toBe("The scenario had nothing on this, so it can't say whether it mattered.");
  expect(cell.querySelector('strong')).toBeNull();
  for (const tr of within(routeTable()).getAllByRole('row').slice(1)) {
    const verdict = tr.querySelector('strong')?.textContent;
    const question = within(tr).getAllByRole('cell')[0].textContent;
    const sg = s.suggestions.find((x) => x.text === question);
    const fact = sg && s.facts.find((f) => f.id === sg.fact);
    expect(verdict ?? null).toBe(fact ? { most: 'Most of all.', yes: 'Yes.', no: 'Not here.' }[fact.matters] : null);
  }
});

test('the darker-look offer appears after the first finished session and never again', async () => {
  document.documentElement.setAttribute('data-theme', 'dawn');
  const first = await mount(at('reflect'));
  expect(await screen.findByText('Prefer a darker look?')).toBeInTheDocument();
  await waitFor(async () => expect((await store.getSettings()).coachSeen).toContain('theme-offer'));
  await first.user.click(screen.getByRole('button', { name: 'Switch to Lamplight' }));
  expect(document.documentElement.dataset.theme).toBe('lamplight');
  await waitFor(async () => expect((await store.getSettings()).theme).toBe('lamplight'));
  await first.user.click(screen.getByRole('button', { name: 'Done for now' }));
  await waitFor(() => expect(first.onExit).toHaveBeenCalled());
  first.view.unmount();

  await store.saveSettings({ theme: 'dawn' });
  await mount(at('reflect', 'guided', 'second'));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText('Prefer a darker look?')).toBeNull();
});

function systemIs(dark: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('dark') ? dark : !dark, media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

test('the offer is not made when the app is already dark, and is not marked seen', async () => {
  systemIs(true);
  try {
    const first = await mount(at('reflect'));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText('Prefer a darker look?')).toBeNull();
    expect((await store.getSettings()).coachSeen).not.toContain('theme-offer');
    first.view.unmount();
    // The system turns light later: the offer is still there to be made once.
    systemIs(false);
    await mount(at('reflect', 'guided', 'later'));
    expect(await screen.findByText('Prefer a darker look?')).toBeInTheDocument();
    await waitFor(async () => expect((await store.getSettings()).coachSeen).toContain('theme-offer'));
  } finally {
    // @ts-expect-error the stub is removed for the tests after this one
    delete window.matchMedia;
  }
});

test('the offer is made as before on a light look, and accepting it stores Lamplight as a choice', async () => {
  systemIs(false);
  try {
    const m = await mount(at('reflect'));
    expect(await screen.findByText('Prefer a darker look?')).toBeInTheDocument();
    await m.user.click(screen.getByRole('button', { name: 'Switch to Lamplight' }));
    await waitFor(async () => expect((await store.getSettings()).theme).toBe('lamplight'));
  } finally {
    // @ts-expect-error the stub is removed for the tests after this one
    delete window.matchMedia;
  }
});

test('the darker-look offer is not repeated even when it was shown and ignored', async () => {
  const first = await mount(at('reflect'));
  expect(await screen.findByText('Prefer a darker look?')).toBeInTheDocument();
  await waitFor(async () => expect((await store.getSettings()).coachSeen).toContain('theme-offer'));
  first.view.unmount();
  await mount(at('reflect', 'guided', 'again'));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText('Prefer a darker look?')).toBeNull();
});

test('mentor lines use the voice font; the learner and the interface do not', async () => {
  const { user } = await mount(at('analyse'), [read(MISS, 'Sales.')]);
  await send(user, 'Sales.');
  expect(await screen.findByText(crit(0).nudge)).toHaveStyle({ fontFamily: 'var(--font-voice)' });
  expect(screen.getByText('Sales.')).not.toHaveStyle({ fontFamily: 'var(--font-voice)' });
  expect(screen.getByText('Point 1 of 3')).not.toHaveStyle({ fontFamily: 'var(--font-voice)' });
});

test('an unknown session id shows a way home rather than a blank screen', async () => {
  const onExit = vi.fn();
  render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId="missing" onExit={onExit} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Back to Home' }));
  expect(onExit).toHaveBeenCalled();
});

test('only what an action adds moves: the answer lands and a new tick draws in, a resumed screen stays still', async () => {
  const said = 'Support takes the first call and finance pays.';
  const { user } = await mount(at('analyse'), [read(HIT, said, ['who-else-is-affected']), ack('You found who carries it.')]);
  const question = screen.getByText(s.points[0].question).closest('div')!;
  expect(question).not.toHaveClass('arrive');
  await send(user, said);
  await screen.findByText(shown('You found who carries it.', 0));
  const tick = () => document.querySelector('[data-n]')!;
  expect(tick()).toHaveClass('tick-in');
  expect(document.querySelector('[data-speaker="learner"]')!.closest('.arrive')).not.toBeNull();
  // The touched habit is named in the session panel, which does not move.
  const panel = () => screen.getByRole('list', { name: 'This session' });
  const movingIn = (el: Element) => [el, ...el.querySelectorAll('*')].filter((e) => /\b(arrive|pop|tick-in)\b/.test(e.getAttribute('class') ?? ''));
  expect(within(panel()).getByText('Who else is affected')).toBeInTheDocument();
  expect(movingIn(panel())).toEqual([]);
  // Nothing else in the read moves.
  const card = screen.getByRole('region', { name: "The mentor's read" });
  expect(movingIn(card)).toEqual([tick()]);
  cleanup();

  await mount(await saved());
  expect(screen.getByText(shown('You found who carries it.', 0)).closest('.arrive')).toBeNull();
  expect(tick()).not.toHaveClass('tick-in');
  expect(within(panel()).getByText('Who else is affected')).toBeInTheDocument();
  expect(movingIn(panel())).toEqual([]);
});

test('every animation is switched off under reduced motion', () => {
  const head = '@media (prefers-reduced-motion: no-preference)';
  const start = motionCss.indexOf(head);
  expect(start).toBeGreaterThanOrEqual(0);
  let depth = 0;
  let end = motionCss.indexOf('{', start);
  do {
    if (motionCss[end] === '{') depth++;
    if (motionCss[end] === '}') depth--;
    end++;
  } while (depth > 0);
  const inside = motionCss.slice(start, end);
  const outside = motionCss.slice(0, start) + motionCss.slice(end);
  expect(inside).toMatch(/animation\s*:/);
  expect(outside).not.toMatch(/animation\s*:/);
  expect(outside).not.toMatch(/transition\s*:/);
});

// ---- Fix round 1: focus, announcements, failed saves ----

/** A scripted provider whose calls wait until `release` is called. */
function held(script: ScriptEntry[]) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const scripted = new ScriptedProvider(script);
  const provider: Provider = {
    id: 'scripted',
    model: 'scripted',
    listModels: () => scripted.listModels(),
    structured: async (req) => {
      await gate;
      return scripted.structured(req);
    },
    text: (req) => scripted.text(req),
  };
  return { provider, release: () => release() };
}

/** Focus rests on a usable control or heading inside the session, never on nothing. */
function expectFocusPlaced() {
  const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
  expect(a).not.toBeNull();
  expect(a).not.toBe(document.body);
  expect(a!.disabled ?? false).toBe(false);
  expect(a!.closest('section')).not.toBeNull();
}

test('a whole guided session can be completed with the keyboard, and focus never rests on nothing', async () => {
  const script: ScriptEntry[] = [
    read(HIT, 'Answer 0'),
    ack(ACKS[0]),
    read(HIT, 'Answer 1'),
    ack('You tied Friday to the quarter.'),
    read(HIT_WITH_NUMBER, 'Answer 2'),
    ack(ACKS[1]),
    { purpose: 'draft_note', reply: { note: NOTE } },
    { purpose: 'variant', reply: { note: VARIANT } },
    { purpose: 'reflect_narrative', reply: NARRATIVE },
  ];
  const { user, onExit } = await mount(at('frame'), script);
  const press = async (el: HTMLElement) => {
    el.focus();
    await user.keyboard('{Enter}');
    await waitFor(expectFocusPlaced);
  };
  const settledIn = async (box: () => HTMLElement) => waitFor(() => expect(document.activeElement).toBe(box()));

  // Frame opens on its heading; each chip asked moves focus to the next one, then to I'm ready.
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Frame: decide what to ask' }));
  for (let i = 0; i < 3; i++) {
    const chip = screen.getAllByRole('button').find((b) => b.closest('[aria-label="Suggested questions"]') && !(b as HTMLButtonElement).disabled)!;
    await press(chip);
  }
  expect(document.activeElement).toBe(screen.getByRole('button', { name: "I'm ready" }));
  await press(screen.getByRole('button', { name: "I'm ready" }));
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: /Analyze: Point 1 of 3/ }));

  for (let i = 0; i < 3; i++) {
    answerBox().focus();
    await user.keyboard(`Answer ${i}`);
    await press(screen.getByRole('button', { name: 'Send' }));
    // The point is done, so focus goes to Next; on the next point, to its heading.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' })));
    if (i === 0) {
      // The closed point's reasoning row opens with Enter, and focus stays on it.
      const why = screen.getByRole('button', { name: 'The reasoning behind this question' });
      await press(why);
      expect(why).toHaveAttribute('aria-expanded', 'true');
      expect(document.activeElement).toBe(why);
      expect(screen.getByText('What this point practices')).toBeInTheDocument();
    }
    await press(screen.getByRole('button', { name: 'Next' }));
  }
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Advise: answer the business' }));
  screen.getByRole('textbox', { name: 'Your reply to Dana' }).focus();
  await user.keyboard('Short answer: yes, if.');
  await press(screen.getByRole('button', { name: 'Send' }));
  await settledIn(() => screen.getByRole('textbox', { name: 'Your reply to Dana' }));
  await press(screen.getByRole('button', { name: 'Continue' }));
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: READ_BACK }));
  // The narrative arrives without taking focus from the heading.
  await screen.findByText(NARRATIVE);
  await narrativeSettled();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: READ_BACK }));
  // A read-back row opens with Enter, and focus stays on its button.
  const show = screen.getByRole('button', { name: `Show the read for ${card(0).name}` });
  await press(show);
  expect(show).toHaveAttribute('aria-expanded', 'true');
  expect(document.activeElement).toBe(show);
  expect(within(document.getElementById(show.getAttribute('aria-controls')!)!).getByRole('region', { name: `The mentor's read for ${card(0).name}` })).toBeInTheDocument();
  screen.getByRole('textbox', { name: 'Your answer to the changed fact' }).focus();
  await user.keyboard('No.');
  await press(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done for now' })));
  await user.keyboard('{Enter}');
  await waitFor(() => expect(onExit).toHaveBeenCalled());
  expect((await saved()).stage).toBe('done');
});

test('the mentor\'s extra question can be answered with the keyboard: focus waits in its box, then is placed', async () => {
  let st = at('analyse');
  for (let i = 0; i < 2; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
  const FIRST = 'Yes, if the contract confirms no personal data.';
  const REPLY = 'Cap it at three times the annual fees.';
  const { user } = await mount(st, [
    read([true, false, false], FIRST),
    ack('You named a condition.'),
    { purpose: 'read_answer', reply: { supplies: true, quote: firstWords(REPLY, 4) } },
    ack('A number finance can plan for.'),
  ]);
  answerBox().focus();
  await user.keyboard(FIRST);
  screen.getByRole('button', { name: 'Send' }).focus();
  await user.keyboard('{Enter}');
  await screen.findByText(s.points[2].press!.question);
  // After the crediting read, focus is in the box inside the card, under the question.
  const card_ = screen.getByRole('region', { name: "The mentor's read" });
  await waitFor(() => expect(document.activeElement).toBe(answerBox()));
  expect(card_.contains(document.activeElement)).toBe(true);
  await user.keyboard(REPLY);
  const sendIn = within(card_).getByRole('button', { name: 'Send' });
  sendIn.focus();
  await user.keyboard('{Enter}');
  await screen.findByText(shown('A number finance can plan for.', 2));
  // The box went with the question; focus is placed, on Next, never on nothing.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' })));
  expectFocusPlaced();
});

test('after an answer is read, focus returns to the answer box; help that closes the point moves it to Next', async () => {
  const { user } = await mount(at('analyse'), [read(MISS, 'Sales.')]);
  answerBox().focus();
  await user.keyboard('Sales.');
  screen.getByRole('button', { name: 'Send' }).focus();
  await user.keyboard('{Enter}');
  await screen.findByText(crit(0).nudge);
  await waitFor(() => expect(document.activeElement).toBe(answerBox()));
  screen.getByRole('button', { name: 'Show me' }).focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' })));
});

test('focus does not move while the learner is typing in a usable box', async () => {
  const { user } = await mount(at('analyse'));
  answerBox().focus();
  await user.keyboard('Support');
  await user.click(screen.getByRole('button', { name: 'Nudge me' }));
  answerBox().focus();
  await user.keyboard(' and finance');
  expect(document.activeElement).toBe(answerBox());
  expect(answerBox()).toHaveValue('Support and finance');
});

test('the busy status is announced: the colleague in Frame, the mentor elsewhere', async () => {
  const frame = held([{ purpose: 'match_fact', reply: { fact: null } }]);
  const f = await mount(at('frame'), [], frame.provider);
  const status = () => screen.getAllByRole('status').find((e) => e.closest('section'))!;
  expect(status()).toHaveTextContent('');
  await f.user.type(screen.getByRole('textbox', { name: 'Your own question' }), 'Which law governs?');
  await f.user.click(screen.getByRole('button', { name: 'Ask' }));
  expect(status()).toHaveTextContent('Checking with your colleague…');
  frame.release();
  await waitFor(() => expect(status()).toHaveTextContent(''));
  f.view.unmount();

  const advise = held([{ purpose: 'draft_note', reply: { note: 'A note.' } }]);
  const a = await mount(at('advise', 'guided', 'adv'), [], advise.provider);
  await a.user.type(screen.getByRole('textbox', { name: 'Your reply to Dana' }), 'Hi Dana.');
  await a.user.click(screen.getByRole('button', { name: 'Send' }));
  expect(status()).toHaveTextContent('The mentor is reading…');
  advise.release();
  await screen.findByText('A note.');
  expect(status()).toHaveTextContent('');
});

test('replies from the model sit in announced regions in Frame, Advise and Reflect', async () => {
  const f = await mount(at('frame'));
  await f.user.click(screen.getByRole('button', { name: /Why Friday\?/ }));
  const why = s.facts.find((x) => x.id === 'f-why')!.text;
  expect(screen.getByText(why).closest('[role="log"]')).not.toBeNull();
  f.view.unmount();

  const a = await mount(at('advise', 'guided', 'adv'), [{ purpose: 'draft_note', reply: { note: 'A note.' } }]);
  await a.user.type(screen.getByRole('textbox', { name: 'Your reply to Dana' }), 'Hi Dana.');
  await a.user.click(screen.getByRole('button', { name: 'Send' }));
  expect((await screen.findByText('A note.')).closest('[role="log"]')).not.toBeNull();
  a.view.unmount();

  const r = await mount(at('reflect', 'guided', 'ref'), [{ purpose: 'variant', reply: { note: VARIANT } }]);
  await r.user.type(screen.getByRole('textbox', { name: 'Your answer to the changed fact' }), 'No.');
  await r.user.click(screen.getByRole('button', { name: 'Send' }));
  expect((await screen.findByText(VARIANT)).closest('[role="log"]')).not.toBeNull();
});

test('the counter is not a live region; the last 100 characters are announced politely', async () => {
  const { user } = await mount(at('analyse'));
  const counter = screen.getByText('0 / 1500');
  expect(counter.closest('[aria-live]')).toBeNull();
  expect(screen.queryByText(/characters left/)).toBeNull();
  await user.click(answerBox());
  await user.paste('x'.repeat(1399));
  expect(screen.queryByText(/characters left/)).toBeNull();
  await user.keyboard('y');
  const near = screen.getByText('100 characters left');
  expect(near).toHaveAttribute('aria-live', 'polite');
  await user.keyboard('zz');
  expect(screen.getByText('98 characters left')).toBeInTheDocument();
});

test('a refusal in a session gets its own sentence', async () => {
  const { user } = await mount(at('analyse'), [{ purpose: 'read_answer', reply: { fail: 'refused' } }]);
  await send(user, 'Support and finance.');
  expect(await screen.findByText('The provider declined to answer that. You can rephrase it, or move on.')).toBeInTheDocument();
  expect(answerBox()).toHaveValue('Support and finance.');
});

test('a failed habits save leaves the session at Reflect, says so, and Done for now retries', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const saveHabits = vi.spyOn(store, 'saveHabits').mockRejectedValueOnce(new Error('quota'));
  const { user, onExit } = await mount(at('reflect'));
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  expect(await screen.findByText("Your progress couldn't be saved. Press Done for now to try again.")).toBeInTheDocument();
  expect(onExit).not.toHaveBeenCalled();
  expect((await saved()).stage).toBe('reflect');
  expect(await store.getHabits()).toEqual([]);

  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  expect((await saved()).stage).toBe('done');
  expect(saveHabits).toHaveBeenCalledTimes(2);
  expect((await store.getHabits<HabitRecord>()).length).toBe(3);
  warn.mockRestore();
});

test('a failed habits read is handled the same way', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(store, 'getHabits').mockRejectedValue(new Error('idb down'));
  const { user, onExit } = await mount(at('reflect'));
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  expect(await screen.findByText("Your progress couldn't be saved. Press Done for now to try again.")).toBeInTheDocument();
  expect(onExit).not.toHaveBeenCalled();
  expect((await saved()).stage).toBe('reflect');
  warn.mockRestore();
});

test('in Reflect, could-not-assess offers Try again and a Move on that finishes the session', async () => {
  const bad: ScriptEntry = { purpose: 'variant', reply: { nonsense: true } };
  const { user, onExit } = await mount(at('reflect'), [bad, bad, bad]);
  await user.type(screen.getByRole('textbox', { name: 'Your answer to the changed fact' }), 'No.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(COULD_NOT)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Move on' }));
  await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  expect((await saved()).stage).toBe('done');
  expect((await store.getHabits()).length).toBe(3);
});

test('Done for now during a Reflect call waits for it, then finishes; nothing can be sent while finishing', async () => {
  const h = held([{ purpose: 'variant', reply: { note: VARIANT } }]);
  const saveHabits = vi.spyOn(store, 'saveHabits');
  const { user, onExit } = await mount({ ...at('reflect'), narrative: null }, [], h.provider);
  await user.type(screen.getByRole('textbox', { name: 'Your answer to the changed fact' }), 'No.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  expect(onExit).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Done for now' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  h.release();
  await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  const st = await saved();
  expect(st.stage).toBe('done');
  expect(st.variantNote).toBe(VARIANT);
  expect(saveHabits).toHaveBeenCalledTimes(1);
});

/** A provider whose calls never answer, not even when cancelled. Records each call's signal. */
function neverAnswers() {
  const signals: (AbortSignal | undefined)[] = [];
  const provider: Provider = {
    id: 'scripted',
    model: 'scripted',
    listModels: async () => ({ ok: true, value: [] }),
    structured: (req) => {
      signals.push(req.signal);
      return new Promise(() => {});
    },
    text: (req) => {
      signals.push(req.signal);
      return new Promise(() => {});
    },
  };
  return { provider, signals };
}

/** Starts the stage's model call and waits until it is in flight. */
async function startCall(stage: 'frame' | 'analyse' | 'advise' | 'reflect', user: ReturnType<typeof userEvent.setup>) {
  if (stage === 'frame') {
    await user.type(screen.getByRole('textbox', { name: 'Your own question' }), 'Who signs off on risk?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Checking with your colleague…')).toBeInTheDocument();
    return;
  }
  const box =
    stage === 'analyse'
      ? answerBox()
      : stage === 'advise'
        ? screen.getByRole('textbox', { name: 'Your reply to Dana' })
        : screen.getByRole('textbox', { name: 'Your answer to the changed fact' });
  await user.type(box, 'Support and finance.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('The mentor is reading…')).toBeInTheDocument();
}

test.each(['frame', 'analyse', 'advise'] as const)('in %s, a call that never answers does not keep the learner from leaving, and is cancelled', async (stage) => {
  const never = neverAnswers();
  const { user, onExit } = await mount(at(stage), [], never.provider);
  await startCall(stage, user);
  expect(never.signals).toHaveLength(1);
  expect(never.signals[0]!.aborted).toBe(false);
  const done = screen.getByRole('button', { name: 'Done for now' });
  expect(done).toBeEnabled();
  await user.click(done);
  await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  expect(never.signals[0]!.aborted).toBe(true);
  const st = await saved();
  expect(st.stage).toBe(stage);
  expect(st.points.some((p) => p.pending)).toBe(false);
});

test('in reflect, a call that never answers is given five seconds, then cancelled, and the session finishes with habits applied once', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const never = neverAnswers();
    const saveHabits = vi.spyOn(store, 'saveHabits');
    const { onExit } = await mount({ ...at('reflect'), narrative: null }, [], never.provider);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await startCall('reflect', user);
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await vi.advanceTimersByTimeAsync(FINISH_WAIT_MS - 100);
    expect(onExit).not.toHaveBeenCalled();
    expect(never.signals[0]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    expect(never.signals[0]!.aborted).toBe(true);
    expect((await saved()).stage).toBe('done');
    expect(saveHabits).toHaveBeenCalledTimes(1);
    const records = saveHabits.mock.calls[0][0] as HabitRecord[];
    for (const r of records) expect(r.evidence.filter((e) => e.sessionId === 'sess')).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

test('in reflect, a call that answers "cancelled" after the wait does not undo the finish', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const { onExit } = await mount(at('reflect'), [{ purpose: 'variant', reply: { hang: true } }]);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await startCall('reflect', user);
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await vi.advanceTimersByTimeAsync(FINISH_WAIT_MS + 100);
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(100);
    expect((await saved()).stage).toBe('done');
    expect(screen.queryByRole('alert')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('leaving a session any other way (Change provider, any unmount) cancels the call in flight', async () => {
  const never = neverAnswers();
  const { user, view } = await mount(at('analyse'), [], never.provider);
  await startCall('analyse', user);
  view.unmount();
  expect(never.signals[0]!.aborted).toBe(true);
});

test('a cancelled call shows no error', async () => {
  const { user } = await mount(at('analyse'), [{ purpose: 'read_answer', reply: { fail: 'cancelled' } }]);
  await send(user, 'Support and finance.');
  await waitFor(() => expect(screen.queryByText('The mentor is reading…')).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a cancel while the mentor words a follow-up leaves the point as it was, puts the answer back in the box and shows no error', async () => {
  const { user, onExit, provider } = await mount(at('analyse'), [read(MISS, 'Just Dana.'), { purpose: 'follow_up', reply: { hang: true } }]);
  await send(user, 'Just Dana.');
  await waitFor(() => expect(provider.calls.map((c) => c.purpose)).toEqual(['read_answer', 'follow_up']));
  // The reading is in, the wording is in flight: the screen still says the mentor is reading.
  expect(screen.getByText('The mentor is reading…')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(answerBox()).toHaveValue('Just Dana.'));
  const st = await saved();
  expect(st.points[0]).toMatchObject({ followUps: 0, help: [], pending: false, done: false });
  expect(st.points[0].turns).toEqual([{ role: 'mentor', kind: 'question', text: s.points[0].question }]);
  expect(st.points[0].read).toBeUndefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('after a typed miss the mentor says the follow-up worded to the answer, in place of the card line', async () => {
  const WORDED = 'You named Dana. A year from now, when it goes badly, who else picks up the phone?';
  const { user, provider } = await mount(at('analyse'), [read(MISS, 'Just Dana.'), { purpose: 'follow_up', reply: WORDED }]);
  await send(user, 'Just Dana.');
  expect(await screen.findByText(WORDED)).toBeInTheDocument();
  expect(screen.queryByText(crit(0).nudge)).toBeNull();
  expect(provider.calls.map((c) => c.purpose)).toEqual(['read_answer', 'follow_up']);
  expect((await saved()).points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: WORDED, worded: true });
  // The help buttons still say the card's own line, with no call.
  await user.click(screen.getByRole('button', { name: 'Make it smaller' }));
  expect(screen.getByText(crit(0).smaller_steps[0])).toBeInTheDocument();
  expect(provider.calls).toHaveLength(2);
});

test.each([
  ['truncated', 'The model ran out of room before it finished answering. Try again, or choose a different model.'],
  ['timeout', 'The model took too long to answer. Try again, or choose a different model.'],
])('a %s reply has its own sentence and never becomes an assessment', async (reason, sentence) => {
  const { user } = await mount(at('analyse'), [{ purpose: 'read_answer', reply: { fail: reason } }, { purpose: 'read_answer', reply: { fail: reason } }]);
  await send(user, 'Support and finance.');
  expect(await screen.findByText(sentence)).toBeInTheDocument();
  // A session's own call timing out is not "writing a scenario": no line of fact, and no recommendation.
  expect(screen.queryByText(LOCAL_MODEL_FACT)).toBeNull();
  if (reason === 'timeout') expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
  const st = await saved();
  expect(st.points[0]).toMatchObject({ done: false, outcome: null, followUps: 0 });
  expect(answerBox()).toHaveValue('Support and finance.');
});

test('in reflect, a reply that arrives after the call was given up is dropped, not saved over the finished session', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  try {
    // A provider that ignores cancellation and answers late.
    const h = held([{ purpose: 'variant', reply: { note: VARIANT } }]);
    const { onExit } = await mount({ ...at('reflect'), narrative: null }, [], h.provider);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await startCall('reflect', user);
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await vi.advanceTimersByTimeAsync(FINISH_WAIT_MS + 100);
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    h.release();
    await vi.advanceTimersByTimeAsync(100);
    const st = await saved();
    expect(st.stage).toBe('done');
    expect(st.variantNote).toBeNull();
    expect(screen.queryByText(VARIANT)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('an own question about something already asked says so politely and clears the box', async () => {
  const { user } = await mount(at('frame'), [{ purpose: 'match_fact', reply: { fact: 'f-why' } }]);
  await user.click(screen.getByRole('button', { name: /Why Friday\?/ }));
  const own = screen.getByRole('textbox', { name: 'Your own question' });
  await user.type(own, 'What is behind the Friday deadline?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  const line = await screen.findByText("You've already asked about that. The answer is above.");
  expect(line).toHaveAttribute('aria-live', 'polite');
  expect(own).toHaveValue('');
  expect(screen.getByText('2 questions left')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('every stage the learner sees spells it Analyze', async () => {
  for (const stage of ['frame', 'analyse', 'advise', 'reflect'] as const) {
    const { view } = await mount(at(stage, 'guided', `spell-${stage}`));
    expect(view.container.textContent).not.toMatch(/Analyse/);
    expect(view.container.innerHTML).not.toMatch(/aria-label="[^"]*Analyse/);
    view.unmount();
  }
  await mount(at('analyse', 'guided', 'spell-heading'));
  expect(screen.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeInTheDocument();
});

/** Controls a failure sentence may name, and how to find each on screen. */
const NAMED_CONTROLS: [RegExp, string, () => HTMLElement | null][] = [
  [/\btry again\b/i, 'Try again', () => screen.queryByRole('button', { name: 'Try again' })],
  [/\bmove on\b/i, 'Move on', () => screen.queryByRole('button', { name: 'Move on' })],
  [/\bcontinue\b/i, 'Continue', () => screen.queryByRole('button', { name: 'Continue' })],
  [/\bdone for now\b/i, 'Done for now', () => screen.queryByRole('button', { name: 'Done for now' })],
  [/\bask something else\b/i, 'the own-question box', () => screen.queryByRole('textbox', { name: 'Your own question' })],
  [/\btry the questions again\b/i, 'Try the questions again', () => screen.queryByRole('button', { name: 'Try the questions again' })],
  [/\bgo back to home\b/i, 'Back to Home', () => screen.queryByRole('button', { name: 'Back to Home' })],
  [/\bdo a reviewed scenario again\b/i, 'Do a reviewed scenario again', () => screen.queryByRole('button', { name: 'Do a reviewed scenario again' })],
];
/**
 * In place of Frame while a written scenario's questions are written (state B), retrying is Try the questions again:
 * a sentence there that says to try again names that button.
 */
const IN_STATE_B: [RegExp, string, () => HTMLElement | null][] = [
  [/\btry again\b/i, 'Try the questions again', () => screen.queryByRole('button', { name: 'Try the questions again' })],
  ...NAMED_CONTROLS.filter(([pattern]) => !pattern.test('try again')),
];
const draftOnly = (m: Record<string, unknown>) => Object.values(m)[0];
const DRAFT_ID = 'g-157';
const DRAFT_PLAN: GeneratePlan = {
  source: 'generate', level: 'guided', kind: 'routine',
  targets: [
    { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh },
    { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
    { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fits },
  ],
  industry: 'logistics platform', dealType: 'API integration partnership', topics: ['liability-caps'], contrastWith: null,
  lenses: ['stakes', 'assumptions', 'adversary'], anchor: 'who-else-is-affected',
};
/** A written scenario's session on its draft, as the waiting screen hands it over. */
function draftStart(): DraftStart {
  const reply = draftOnly(import.meta.glob('../../engine/fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
  const situation = situationFrom(reply, colleagueFor(DRAFT_ID), DRAFT_PLAN.dealType).situation;
  const { points: _none, ...draft } = assembleScenario(situation, [], DRAFT_PLAN, DRAFT_ID, 'scripted');
  return { plan: DRAFT_PLAN, content, scenarioId: DRAFT_ID, draft, situation };
}
const PURPOSE = { frame: 'match_fact', analyse: 'read_answer', advise: 'draft_note', reflect: 'variant' } as const;
const SHOWN_REASONS = ['unusable', 'truncated', 'refused', 'auth', 'rate_limit', 'network', 'provider', 'timeout'] as const;

// Each stage and reason is its own case, so each is quick and names its own failure. The coverage floors count matches
// across the whole table, so they are checked once every case has run (afterAll), with the same meaning as before.
describe('every failure sentence names only controls that are on screen and usable, in every stage', () => {
  let checked = 0;
  let cases = 0;
  const table = (['frame', 'analyse', 'advise', 'reflect'] as const).flatMap((stage) => SHOWN_REASONS.map((reason) => [stage, reason] as const));
  afterAll(() => {
    // Only when the whole table ran (a filtered run proves nothing about the floor).
    // Every sentence but the Ollama start-up help names at least one control.
    if (cases === table.length) expect(checked).toBeGreaterThanOrEqual(table.length - 1);
  });
  test.each(table)('%s, %s', async (stage, reason) => {
    const reply = reason === 'unusable' ? { nonsense: true } : { fail: reason };
    const script = Array.from({ length: 3 }, () => ({ purpose: PURPOSE[stage], reply }) as ScriptEntry);
    const { user, view } = await mount(at(stage, 'guided', `named-${stage}-${reason}`), script);
    if (stage === 'frame') {
      await user.type(screen.getByRole('textbox', { name: 'Your own question' }), 'Who signs off on risk?');
      await user.click(screen.getByRole('button', { name: 'Ask' }));
    } else {
      const box =
        stage === 'analyse'
          ? answerBox()
          : screen.getByRole('textbox', { name: stage === 'advise' ? 'Your reply to Dana' : 'Your answer to the changed fact' });
      await user.type(box, 'Support and finance.');
      await user.click(screen.getByRole('button', { name: 'Send' }));
    }
    const alert = await screen.findByRole('alert');
    const sentence = alert.querySelector('p')!.textContent!;
    for (const [pattern, name, find] of NAMED_CONTROLS) {
      if (!pattern.test(sentence)) continue;
      const control = find();
      expect(control, `${stage}/${reason}: "${sentence}" names ${name}`).not.toBeNull();
      expect(control, `${stage}/${reason}: ${name} is usable`).toBeEnabled();
      checked++;
    }
    cases++;
    view.unmount();
  });
});

// In place of Frame while a written scenario's questions are written: every sentence of the failure screen, for every
// reason, on a scripted provider and on Anthropic. One case each; the floor is checked once the table has run.
describe('in state B, every failure sentence names only controls that are on screen and usable', () => {
  let inB = 0;
  let cases = 0;
  const table = (['scripted', 'anthropic'] as const).flatMap((id) => SHOWN_REASONS.map((reason) => [id, reason] as const));
  afterAll(() => {
    // Each screen says to try the questions again and to go back to Home, and most failures' own sentences more.
    if (cases === table.length) expect(inB).toBeGreaterThanOrEqual(2 * table.length);
  });
  test.each(table)('%s, %s', async (id, reason) => {
    const reply = reason === 'unusable' ? { nonsense: true } : { fail: reason };
    const script = Array.from({ length: reason === 'unusable' ? 9 : 1 }, () => ({ purpose: 'generate_point', reply }) as ScriptEntry);
    const p = new ScriptedProvider(script);
    const as: Provider = { id, model: p.model, listModels: () => p.listModels(), text: (r) => p.text(r), structured: (r) => p.structured(r) };
    const view = render(<SessionView store={store} catalog={catalogOf(content)} provider={as} sessionId={`b-${id}-${reason}`} draft={draftStart()} />);
    const alert = await screen.findByRole('alert');
    for (const para of alert.querySelectorAll('p')) {
      const sentence = para.textContent!;
      for (const [pattern, name, find] of IN_STATE_B) {
        if (!pattern.test(sentence)) continue;
        const control = find();
        expect(control, `state B/${id}/${reason}: "${sentence}" names ${name}`).not.toBeNull();
        expect(control, `state B/${id}/${reason}: ${name} is usable`).toBeEnabled();
        inB++;
      }
    }
    cases++;
    view.unmount();
  });
});

// The learner's own scenario's Reflect, where the hypothetical's note fails for each reason: its sentence names only
// controls on that screen. One case each; the floor is checked once the table has run.
describe('in an own session\'s Reflect, every failure sentence names only controls that are on screen and usable', () => {
  let named = 0;
  let cases = 0;
  const table = SHOWN_REASONS.map((reason) => [reason] as const);
  afterAll(() => {
    // Every sentence but the note line (unusable: it names no control) and the Ollama start-up help names one.
    if (cases === table.length) expect(named).toBeGreaterThanOrEqual(table.length - 2);
  });
  test.each(table)('%s', async (reason) => {
    const reply = reason === 'unusable' ? { nonsense: true } : { fail: reason };
    await store.saveScenario(ownScenario());
    const script: ScriptEntry[] = [
      { purpose: 'reflect_narrative', reply: 'Strongest on who carries the exit.' },
      ...Array.from({ length: 3 }, () => ({ purpose: 'variant', reply }) as ScriptEntry),
    ];
    const { user, view } = await mount(ownAt('reflect', ownScenario(), `own-${reason}`), script);
    await user.type(screen.getByRole('textbox', { name: 'Your reply to the hypothetical' }), 'I would ask about timing.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    const alert = await screen.findByRole('alert');
    const sentence = alert.querySelector('p')!.textContent!;
    expect(sentence, reason).not.toMatch(/cancel and change your text/i);
    for (const [pattern, name, find] of NAMED_CONTROLS) {
      if (!pattern.test(sentence)) continue;
      const control = find();
      expect(control, `own reflect/${reason}: "${sentence}" names ${name}`).not.toBeNull();
      expect(control, `own reflect/${reason}: ${name} is usable`).toBeEnabled();
      named++;
    }
    cases++;
    view.unmount();
  });
});

test('in Analyze, a refusal offers Move on, which closes the point with no outcome', async () => {
  const { user } = await mount(at('analyse'), [{ purpose: 'read_answer', reply: { fail: 'refused' } }]);
  await send(user, 'Support and finance.');
  await user.click(await screen.findByRole('button', { name: 'Move on' }));
  expect(await screen.findByText(s.points[1].question)).toBeInTheDocument();
  await waitFor(async () => expect((await saved()).points[0]).toMatchObject({ done: true, outcome: null }));
});

test('in Frame, an unusable match speaks of the question, not of an answer', async () => {
  const bad: ScriptEntry = { purpose: 'match_fact', reply: { nonsense: true } };
  const { user } = await mount(at('frame'), [bad, bad, bad]);
  await user.type(screen.getByRole('textbox', { name: 'Your own question' }), 'Who signs off on risk?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  expect(await screen.findByText("Your colleague's answer couldn't be worked out for that question. Try again, or ask something else.")).toBeInTheDocument();
  expect(screen.queryByText(/could not assess that answer/)).toBeNull();
});

test('Try again is disabled when the box has been emptied, as Send is', async () => {
  const { user } = await mount(at('analyse'), [{ purpose: 'read_answer', reply: { fail: 'network' } }]);
  await send(user, 'Support and finance.');
  const again = await screen.findByRole('button', { name: 'Try again' });
  expect(again).toBeEnabled();
  await user.clear(answerBox());
  expect(again).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  await user.type(answerBox(), 'x');
  expect(again).toBeEnabled();
});

test('no recommendation note is shown with a truncated reply in a session, since it recommends no model', async () => {
  const cut: ScriptEntry = { purpose: 'read_answer', reply: { fail: 'truncated' } };
  const { user } = await mount(at('analyse'), [cut, cut]);
  await send(user, 'Support and finance.');
  const sentence = await screen.findByText('The model ran out of room before it finished answering. Try again, or choose a different model.');
  expect(sentence.nextElementSibling?.textContent ?? '').not.toBe(RECOMMENDATION_NOTE);
  expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
});

test('the own-question box shows a counter, as the answer box does, and announces the last stretch', async () => {
  const { user } = await mount(at('frame'));
  const own = screen.getByRole('textbox', { name: 'Your own question' });
  expect(screen.getByText('0 / 300')).toBeInTheDocument();
  await user.click(own);
  await user.paste('q'.repeat(199));
  expect(screen.getByText('199 / 300')).toBeInTheDocument();
  expect(screen.queryByText(/characters left/)).toBeNull();
  await user.keyboard('q');
  const near = screen.getByText('100 characters left');
  expect(near).toHaveAttribute('aria-live', 'polite');
  await user.paste('q'.repeat(200));
  expect(own).toHaveValue('q'.repeat(300));
  expect(screen.getByText('300 / 300')).toBeInTheDocument();
  expect(screen.getByText('0 characters left')).toBeInTheDocument();
});

test('the nudge and smaller-question tags are muted text, marked by a dot in the nudge colour', async () => {
  const { MentorLine } = await import('./parts');
  const { container } = render(
    <>
      <MentorLine text="a" kind="nudge" />
      <MentorLine text="b" kind="smaller" />
    </>,
  );
  const tags = [...container.querySelectorAll<HTMLElement>('[data-tag]')];
  expect(tags.map((t) => t.textContent)).toEqual(['nudge', 'smaller question']);
  for (const t of tags) {
    expect(t.style.color).toBe('var(--muted)');
    const dot = t.querySelector<HTMLElement>('[aria-hidden="true"]')!;
    expect(dot.style.background).toBe('var(--nudge)');
    expect(dot.textContent).toBe('');
  }
});

test('a session whose scenario no longer exists shows the way home instead of breaking', async () => {
  const st = { ...at('frame'), scenarioId: 'retired-scenario' };
  await store.saveSession(st);
  const onExit = vi.fn();
  render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId={st.id} onExit={onExit} />);
  expect(await screen.findByText('This session could not be found.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Back to Home' }));
  expect(onExit).toHaveBeenCalledTimes(1);
});

describe('the press on the yes-if point', () => {
  const PRESS = s.points[2].press!;
  const KEY_ONLY = [true, false, false];
  const BOTH = [true, true, false];
  const ACK = 'You named a condition Northwind can meet: that is offering a yes-if.';
  /** The scripted reading of a reply to the press: one yes or no, quoting the reply when it says yes. */
  const reply = (supplies: boolean, said = ''): ScriptEntry => ({ purpose: 'read_answer', reply: { supplies, quote: supplies ? firstWords(said, 4) : '' } });

  /** A session saved at the start of the yes-if point, the two points before it shown. */
  function atYesIf(id = 'sess'): SessionState {
    let st = at('analyse', 'guided', id);
    for (let i = 0; i < 2; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
    expect(st.current).toBe(2);
    return st;
  }

  async function reachPress(script: ScriptEntry[] = []) {
    const mounted = await mount(atYesIf(), [read(KEY_ONLY, 'Yes, if the contract confirms no personal data.', ['offer-a-yes-if']), ack(ACK), ...script]);
    await send(mounted.user, 'Yes, if the contract confirms no personal data.');
    await screen.findByText(PRESS.question);
    return mounted;
  }

  test('credits the habit, then asks the press as a mentor question with the answer box still open', async () => {
    await reachPress();
    const lines = [...document.querySelectorAll('[data-speaker="mentor"]')];
    expect(lines.slice(-2).map((e) => e.textContent)).toEqual([ACK, PRESS.question]);
    // Mentor voice, under the read's own heading rather than the nudge's tag.
    const question = lines.at(-1)!;
    expect((question as HTMLElement).style.fontFamily).toBe('var(--font-voice)');
    expect(question.parentElement!.querySelector('[data-tag]')).toBeNull();
    expect(within(question.parentElement!).getByRole('heading', { name: 'One more question' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(answerBox()).toBeEnabled();
    expect(answerBox()).toHaveValue('');
    expect(screen.getByRole('button', { name: "I'm not sure" })).toBeEnabled();
    expectHelpButtons(true);
    expect((await saved()).points[2]).toMatchObject({ pressed: true, done: false, outcome: null, pending: false });
  });

  test('a reply with a number closes the point with an acknowledgement and offers Next', async () => {
    const closing = 'Three times the fees is a number finance can plan for.';
    const { user } = await reachPress([reply(true, 'Cap it at three times the annual fees.'), ack(closing)]);
    await send(user, 'Cap it at three times the annual fees.');
    expect(await screen.findByText(shown(closing, 2))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect((await saved()).points[2]).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('a reply without one closes with the telling line, set as a plain mentor line', async () => {
    const { user } = await reachPress([reply(false)]);
    await send(user, 'It could be anything, I suppose.');
    const tell = await screen.findByText(PRESS.tell);
    expect(tell.parentElement!.querySelector('[data-tag]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect((await saved()).points[2]).toMatchObject({ done: true, outcome: 'unaided', followUps: 0 });
  });

  test.each(["I'm not sure", ...HELP])('%s while pressed does something: it closes with the telling line, never the reveal', async (name) => {
    const { user, provider } = await reachPress();
    const calls = provider.calls.length;
    await user.click(screen.getByRole('button', { name }));
    expect(await screen.findByText(PRESS.tell)).toBeInTheDocument();
    expect(mentorTexts().some((t) => t.includes(s.points[2].reveal))).toBe(false);
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect(provider.calls.length).toBe(calls);
    expect((await saved()).points[2]).toMatchObject({ done: true, outcome: 'unaided', followUps: 0, help: [] });
  });

  test('an answer that already names a number is not pressed', async () => {
    const { user } = await mount(atYesIf(), [read(BOTH, 'A higher cap for breaches, at a stated multiple of fees.', ['offer-a-yes-if']), ack(ACK)]);
    await send(user, 'A higher cap for breaches, at a stated multiple of fees.');
    expect(await screen.findByText(shown(ACK, 2))).toBeInTheDocument();
    expect(screen.queryByText(PRESS.question)).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  test('a reload in the middle of the press comes back to the press question and takes the reply', async () => {
    const first = await reachPress();
    first.view.unmount();
    const closing = 'A stated multiple keeps the yes one the company can carry.';
    const { user } = await mount(await saved(), [reply(true, 'Two times the annual fees.'), ack(closing)]);
    expect(mentorTexts().at(-1)).toBe(PRESS.question);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    await send(user, 'Two times the annual fees.');
    expect(await screen.findByText(shown(closing, 2))).toBeInTheDocument();
    expect((await saved()).points[2]).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('when the provider declines to read the reply, Move on keeps the credit', async () => {
    const { user } = await reachPress([{ purpose: 'read_answer', reply: { fail: 'refused' } }]);
    await send(user, 'Three times the annual fees.');
    expect(await screen.findByText('The provider declined to answer that. You can rephrase it, or move on.')).toBeInTheDocument();
    // The press is still open, with the learner's words back in the box.
    expect(answerBox()).toHaveValue('Three times the annual fees.');
    await user.click(screen.getByRole('button', { name: 'Move on' }));
    await screen.findByRole('heading', { name: 'Advise: answer the business' });
    expect((await saved()).points[2]).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('when the reply cannot be assessed, Move on keeps the credit', async () => {
    const { user } = await reachPress([unusable, unusable, unusable]);
    await send(user, 'Hmm.');
    expect(await screen.findByText(COULD_NOT)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move on' }));
    await screen.findByRole('heading', { name: 'Advise: answer the business' });
    expect((await saved()).points[2]).toMatchObject({ done: true, outcome: 'unaided' });
  });
});

describe("the mentor's read", () => {
  const YES_IF = s.points[2];
  const LABELS = YES_IF.notices.map((n) => n.label);
  const ACK = 'You named a condition Northwind can meet: that is offering a yes-if.';
  const CLOSING = 'Three times the fees is a number finance can plan for.';
  const FIRST = 'Yes, if the contract confirms no personal data.';
  const REPLY = 'Cap it at three times the annual fees.';
  const reply = (supplies: boolean, said = ''): ScriptEntry => ({ purpose: 'read_answer', reply: { supplies, quote: supplies ? firstWords(said, 4) : '' } });
  const readCard = () => screen.getByRole('region', { name: "The mentor's read" });
  const readList = () => screen.getByRole('list', { name: 'What this answer showed' });
  const isTick = (li: HTMLElement) => li.querySelector('[data-n]') !== null;
  /** The mark whose number(s), the text right after it, include `n`. */
  const markWithNumber = (n: string | null) =>
    [...document.querySelectorAll('mark')].find((m) => (m.nextSibling?.textContent ?? '').split(/,\s*/).includes(n ?? ''))!;
  const countStatus = () => screen.getByRole('status', { name: "The mentor's read count" });

  function atYesIf(): SessionState {
    let st = at('analyse');
    for (let i = 0; i < 2; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
    return st;
  }

  /** Point 3 credited on its key notice only, so pressed and open; then the reply supplies the number. */
  async function pressThenClose() {
    const m = await mount(atYesIf(), [read([true, false, false], FIRST, ['offer-a-yes-if']), ack(ACK), reply(true, REPLY), ack(CLOSING)]);
    await send(m.user, FIRST);
    await screen.findByText(YES_IF.press!.question);
    return m;
  }

  test('while a point is open, an unfound specific’s label is nowhere in the document', async () => {
    const { user } = await pressThenClose();
    expect(document.body.innerHTML).toContain(LABELS[0]);
    for (const l of [LABELS[1], LABELS[2]]) expect(document.body.innerHTML).not.toContain(l);
    expect(within(readCard()).getByText('Two more things to find')).toBeInTheDocument();
    await send(user, REPLY);
    await screen.findByText(shown(CLOSING, 2));
    for (const l of LABELS) expect(document.body.innerHTML).toContain(l);
    // The one never shown is named once the point closes, and says so.
    const missed = within(readList()).getByText(LABELS[2]).closest('li')!;
    expect(within(missed).getByText('Not yet')).toBeInTheDocument();
  });

  test('every tick on the page has beside it words the learner typed', async () => {
    const { user } = await pressThenClose();
    const typed = [FIRST, REPLY];
    const check = (expected: number) => {
      const ticks = within(readList()).getAllByRole('listitem').filter(isTick);
      expect(ticks).toHaveLength(expected);
      for (const row of ticks) {
        const q = row.querySelector('q')!.textContent!.replace(/…$/, '');
        expect(q.length).toBeGreaterThan(0);
        expect(typed.some((t) => t.includes(q))).toBe(true);
        const n = row.querySelector('[data-n]')!.textContent;
        expect(markWithNumber(n).textContent).toContain(q);
      }
    };
    check(1);
    await send(user, REPLY);
    await screen.findByText(shown(CLOSING, 2));
    check(2);
  });

  test('marks in the answer carry numbers, not colour alone', async () => {
    const { user } = await pressThenClose();
    await send(user, REPLY);
    await screen.findByText(shown(CLOSING, 2));
    const marks = [...document.querySelectorAll('mark')];
    expect(marks.length).toBe(2);
    const numbers = marks.flatMap((m) => {
      const after = m.nextSibling?.textContent ?? '';
      expect(after).toMatch(/^\d+(, \d+)*$/);
      return after.split(', ');
    });
    expect(numbers).toEqual(['1', '2']);
    // The numbers are the checklist's.
    const rowNumbers = within(readList()).getAllByRole('listitem').filter(isTick).map((li) => li.querySelector('[data-n]')!.textContent);
    expect(rowNumbers).toEqual(numbers);
  });

  test('a new read is announced by its count', async () => {
    const said = 'Support takes the first call and finance pays.';
    const { view, user } = await mount(at('analyse'), [read(HIT, said), ack(ACKS[0])]);
    expect(countStatus()).toHaveTextContent('');
    await send(user, said);
    await screen.findByText(shown(ACKS[0], 0));
    expect(countStatus()).toHaveTextContent('1 of 3 found');
    expect(within(readCard()).getByText('1 of 3 found')).toBeInTheDocument();
    view.unmount();
    // A resumed screen shows the count but does not announce it again.
    await mount(await saved());
    expect(within(readCard()).getByText('1 of 3 found')).toBeInTheDocument();
    expect(countStatus()).toHaveTextContent('');
  });

  test('a second read with the same count is announced again', async () => {
    const { user } = await mount(at('analyse'), [read(MISS, 'Sales.'), read(MISS, 'Still sales.')]);
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    expect(countStatus()).toHaveTextContent('0 of 3 found');
    // What assistive technology hears: text added to the live region.
    const added: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData') added.push(r.target.textContent ?? '');
        for (const n of r.addedNodes) added.push(n.textContent ?? '');
      }
    });
    watch.observe(countStatus(), { childList: true, subtree: true, characterData: true });
    await send(user, 'Still sales.');
    await screen.findByText(crit(0).smaller_steps[0]);
    await waitFor(() => expect(added).toContain('0 of 3 found'));
    watch.disconnect();
    expect(countStatus()).toHaveTextContent('0 of 3 found');
  });

  test('an action that brings no new read leaves no tick drawing in', async () => {
    const said = 'Neither team has seen the term, so I would ask.';
    const { user } = await mount(at('analyse'), [read([false, true, false], said)]);
    await send(user, said);
    await screen.findByText(crit(0).nudge);
    const tick = () => readList().querySelector('[data-n]')!;
    expect(tick()).toHaveClass('tick-in');
    await user.click(screen.getByRole('button', { name: 'Show me' }));
    await screen.findByText(s.points[0].reveal, { exact: false });
    expect(tick()).not.toHaveClass('tick-in');
    expect(document.querySelectorAll('.tick-in')).toHaveLength(0);
  });

  test('a miss shows what was found, says how many are left, and makes no acknowledgement call', async () => {
    const p0 = s.points[0].notices.map((n) => n.label);
    const said = 'Neither team has seen the term, so I would ask.';
    const { user, provider } = await mount(at('analyse'), [read([false, true, false], said)]);
    await send(user, said);
    expect(await screen.findByText(crit(0).nudge)).toBeInTheDocument();
    expect(within(readCard()).getByText('1 of 3 found')).toBeInTheDocument();
    const tick = within(readList()).getAllByRole('listitem').filter(isTick);
    expect(tick).toHaveLength(1);
    expect(within(tick[0]).getByText(p0[1])).toBeInTheDocument();
    expect(within(readList()).getByText('Two more things to find')).toBeInTheDocument();
    for (const l of [p0[0], p0[2]]) expect(document.body.innerHTML).not.toContain(l);
    expect(screen.queryByRole('region', { name: 'What you got right' })).toBeNull();
    expect(provider.calls.map((c) => c.purpose)).not.toContain('acknowledge');
  });

  test('the standing line sits under every read, plural once the point has two answers', async () => {
    const SINGLE = "This is the AI mentor's reading of your answer.";
    const PLURAL = "This is the AI mentor's reading of your answers.";
    const second = 'Support takes the first call and finance pays.';
    const { user } = await mount(at('analyse'), [read(MISS, 'Sales.'), read(HIT, second), ack(ACKS[0])]);
    expect(screen.queryByText(SINGLE)).toBeNull();
    expect(screen.queryByRole('region', { name: "The mentor's read" })).toBeNull();
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    const line = within(readCard()).getByText(SINGLE);
    // Under the read: after the checklist.
    expect(readList().compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(readCard()).getByText('0 of 3 found')).toBeInTheDocument();
    await send(user, second);
    await screen.findByText(shown(ACKS[0], 0));
    expect(within(readCard()).getByText(PLURAL)).toBeInTheDocument();
    expect(screen.queryByText(SINGLE)).toBeNull();
    // The sample's scripted line is the sample's alone.
    expect(document.body.textContent).not.toContain(SAMPLE_STANDING);
  });

  test('only What you got right is set on the lantern in the read', async () => {
    await pressThenClose();
    const right = screen.getByRole('region', { name: 'What you got right' });
    expect(within(right).getByText(ACK)).toHaveStyle({ fontFamily: 'var(--font-voice)' });
    const lit = [readCard(), ...readCard().querySelectorAll<HTMLElement>('*')].filter((e) => (e.getAttribute('style') ?? '').includes('--lantern'));
    expect(lit.length).toBeGreaterThan(0);
    for (const e of lit) expect(right.contains(e)).toBe(true);
  });

  test('while pressed, the press question and its answer box sit in the read under One more question', async () => {
    const { user } = await pressThenClose();
    const card = readCard();
    const more = within(card).getByRole('heading', { name: 'One more question' });
    expect(more.parentElement!.textContent).toContain(YES_IF.press!.question);
    expect(screen.getAllByRole('textbox', { name: 'Your answer' })).toHaveLength(1);
    expect(card.contains(answerBox())).toBe(true);
    expect(card.contains(screen.getByRole('button', { name: 'Send' }))).toBe(true);
    expect(card.contains(screen.getByRole('button', { name: "I'm not sure" }))).toBe(true);
    // The help buttons stay in Need a hand?, outside the read.
    expect(card.contains(screen.getByRole('button', { name: 'Show me' }))).toBe(false);
    await send(user, REPLY);
    await screen.findByText(shown(CLOSING, 2));
    expect(within(readCard()).queryByRole('heading', { name: 'One more question' })).toBeNull();
    expect(screen.getByRole('region', { name: 'What you got right' }).textContent).toContain(CLOSING);
  });

  test('while the reply to One more question is being read, it sits in the log before the read card, where it lands', async () => {
    // The first reading answers; the reading of the press reply waits until released.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const scripted = new ScriptedProvider([read([true, false, false], FIRST, ['offer-a-yes-if']), ack(ACK), reply(true, REPLY), ack(CLOSING)]);
    let reads = 0;
    const provider: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: () => scripted.listModels(),
      structured: async (req) => {
        if (reads++ > 0) await gate;
        return scripted.structured(req);
      },
      text: (req) => scripted.text(req),
    };
    const { user } = await mount(atYesIf(), [], provider);
    await send(user, FIRST);
    await screen.findByText(YES_IF.press!.question);
    await send(user, REPLY);
    const bubble = () => [...document.querySelectorAll('[data-speaker="learner"]')].find((e) => (e.textContent ?? '').includes('annual fees'));
    await waitFor(() => expect(bubble()).toBeDefined());
    // In flight: the press stays in the card with its box disabled, and the reply is already in the log above the card.
    expect(scripted.calls.filter((c) => c.purpose === 'read_answer')).toHaveLength(1);
    expect(within(readCard()).getByRole('heading', { name: 'One more question' })).toBeInTheDocument();
    expect(readCard().contains(answerBox())).toBe(true);
    expect(answerBox()).toBeDisabled();
    expect(readCard().contains(bubble()!)).toBe(false);
    expect(bubble()!.compareDocumentPosition(readCard()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Read: the same order holds.
    release();
    await screen.findByText(shown(CLOSING, 2));
    expect(readCard().contains(bubble()!)).toBe(false);
    expect(bubble()!.compareDocumentPosition(readCard()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('the box under One more question is described by the question, and the read that asks it announces it', async () => {
    const { user } = await pressThenClose();
    const question = YES_IF.press!.question;
    expect(answerBox()).toHaveAccessibleDescription(question);
    expect(countStatus()).toHaveTextContent(`1 of 3 found. One more question: ${question}`);
    // The read that closes the press asks nothing more: the count alone, and the box is gone.
    await send(user, REPLY);
    await screen.findByText(shown(CLOSING, 2));
    expect(countStatus()).toHaveTextContent('2 of 3 found');
    expect(countStatus().textContent).not.toContain('One more question');
  });

  test('a read that does not ask the extra question announces the count alone, and the box has no description', async () => {
    const said = 'Support takes the first call and finance pays.';
    const { user } = await mount(at('analyse'), [read(MISS, 'Sales.'), read(HIT, said), ack(ACKS[0])]);
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    expect(countStatus()).toHaveTextContent('0 of 3 found');
    expect(countStatus().textContent).not.toContain('One more question');
    expect(answerBox()).not.toHaveAttribute('aria-describedby');
    await send(user, said);
    await screen.findByText(shown(ACKS[0], 0));
    expect(countStatus()).toHaveTextContent('1 of 3 found');
    expect(countStatus().textContent).not.toContain('One more question');
  });

  /** A point closed with no answer read shows the read too: every label, 0 found, unplaced, the reasoning row. */
  function expectEmptyRead(point: number, note: 'Shown to you' | 'Not yet') {
    const labels = s.points[point].notices.map((n) => n.label);
    const card_ = readCard();
    expect(within(card_).getByText(`0 of ${labels.length} found`)).toBeInTheDocument();
    const rows = within(readList()).getAllByRole('listitem');
    expect(rows.map((li) => li.querySelector('strong')?.textContent)).toEqual(labels);
    for (const li of rows) expect(within(li).getByText(note)).toBeInTheDocument();
    expect(rows.some(isTick)).toBe(false);
    expect(within(card_).queryByRole('region', { name: 'What you got right' })).toBeNull();
    expect(within(card_).getByRole('list', { name: 'Where this answer sits for this habit' })).toBeInTheDocument();
    expect(within(card_).getByText('Not placed. Open to practice again.')).toBeInTheDocument();
    expect(card_.querySelector('[aria-current]')).toBeNull();
    expect(within(card_).queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    expect(within(card_).getByRole('button', { name: 'The reasoning behind this question' })).toBeInTheDocument();
    // Nothing was typed and nothing was read: no standing line about a reading.
    expect(card_.textContent).not.toMatch(/This is the AI mentor's reading/);
  }

  test('Show me at once closes the point with its read: every label Shown to you, nothing placed, the reasoning row', async () => {
    const { user } = await mount(at('analyse'));
    expect(screen.queryByRole('region', { name: "The mentor's read" })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show me' }));
    await screen.findByText(s.points[0].reveal, { exact: false });
    expectEmptyRead(0, 'Shown to you');
    // The card follows the reveal: it stands after every turn of the closed point.
    const reveal = screen.getByText(s.points[0].reveal, { exact: false });
    expect(reveal.compareDocumentPosition(readCard()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Nothing is stored for it.
    expect((await saved()).points[0].read).toBeUndefined();
  });

  test('three I\'m not sure presses end in a reveal with the read, all labels Shown to you; the panel and the read back still say Shown', async () => {
    const { user } = await mount(at('analyse'));
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: "I'm not sure" }));
    await screen.findByText(s.points[0].reveal, { exact: false });
    expectEmptyRead(0, 'Shown to you');
    const panelRow = within(screen.getByRole('list', { name: 'This session' })).getAllByRole('listitem')[0];
    expect(panelRow.textContent).toBe(`${card(0).name}Shown · Open to practice again`);
  });

  test('the help buttons alone close the point with its read too', async () => {
    const { user } = await mount(at('analyse'));
    await user.click(screen.getByRole('button', { name: 'Nudge me' }));
    await user.click(screen.getByRole('button', { name: 'Make it smaller' }));
    await user.click(screen.getByRole('button', { name: 'Nudge me' }));
    await screen.findByText(s.points[0].reveal, { exact: false });
    expectEmptyRead(0, 'Shown to you');
  });

  test('a point credited before the read existed still shows no read', async () => {
    const st = at('analyse');
    st.points[0] = { ...st.points[0], done: true, outcome: 'unaided', turns: [...st.points[0].turns, { role: 'learner', text: 'Support and finance.' }, { role: 'mentor', text: ACKS[0], kind: 'acknowledge' }] };
    await mount(st);
    expect(screen.getByText(ACKS[0])).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: "The mentor's read" })).toBeNull();
  });

  /** A provider whose acknowledgement number `held` (0-based) streams only when the test says, and answers when released. */
  function heldAck(script: ScriptEntry[], held: number) {
    const scripted = new ScriptedProvider(script);
    let acks = 0;
    const ctl = { onText: undefined as ((d: string) => void) | undefined, answer: undefined as ((v: string) => void) | undefined };
    const provider: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: () => scripted.listModels(),
      structured: (req) => scripted.structured(req),
      text: (req) => {
        if (acks++ !== held) return scripted.text(req);
        ctl.onText = req.onText;
        return new Promise((r) => (ctl.answer = (v) => r({ ok: true, value: v })));
      },
    };
    return { provider, ctl };
  }
  const rightBlocks = () => screen.queryAllByRole('region', { name: 'What you got right' });

  test('the read appears when the reading is done, and the acknowledgement streams into it without anything moving', async () => {
    const SAID_ = 'Support takes the first call and finance pays.';
    const { provider, ctl } = heldAck([read(HIT, SAID_)], 0);
    const { user } = await mount(at('analyse'), [], provider);
    const heard: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) heard.push(n.textContent ?? '');
    });
    watch.observe(countStatus(), { childList: true, subtree: true });
    await send(user, SAID_);
    await waitFor(() => expect(ctl.onText).toBeDefined());
    // The reading is done: the card with its tick is there before the acknowledgement has said a word.
    const card_ = readCard();
    const list = readList();
    expect(within(list).getAllByRole('listitem').filter(isTick)).toHaveLength(1);
    expect(within(card_).getByText('1 of 3 found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(answerBox()).toBeDisabled();
    expectHelpButtons(false);
    // The answer shows once: as the preview's turn, not again as the answer in flight.
    expect([...document.querySelectorAll('[data-speaker="learner"]')].filter((e) => (e.textContent ?? '').includes('finance pays'))).toHaveLength(1);
    // Nothing is stored until the call returns.
    expect((await saved()).points[0].turns.some((t) => t.text === SAID_)).toBe(false);
    expect((await saved()).points[0].read).toBeUndefined();
    // A note streams through the hold-back (80 characters, ruling 14): nothing shows before they have arrived.
    act(() => ctl.onText!('You named support '));
    expect(rightBlocks()).toHaveLength(0);
    act(() => ctl.onText!('and finance, the two teams that carry it, and you named them without being asked. '));
    expect(rightBlocks()).toHaveLength(1);
    const right = rightBlocks()[0];
    expect(card_.contains(right)).toBe(true);
    // Only what will not change shows: the closing sections and the standing line wait for the stored state.
    const closing = () => ({
      ladder: screen.queryByRole('list', { name: 'Where this answer sits for this habit' }),
      adds: screen.queryByRole('region', { name: 'What an expert adds' }),
      reasoning: screen.queryByRole('button', { name: 'The reasoning behind this question' }),
      standing: screen.queryByText("This is the AI mentor's reading of your answer."),
    });
    expect(Object.values(closing()).filter(Boolean)).toHaveLength(0);
    const count = within(card_).getByText('1 of 3 found');
    const rows = within(list).getAllByRole('listitem');
    expect(right.getAttribute('style')).toContain('--lantern');
    expect(right).toHaveTextContent('You named support');
    expect(list.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Arrived: the stored state replaces the preview, and the same nodes stand where they stood.
    act(() => ctl.answer!('You named support and finance.'));
    await screen.findByRole('button', { name: 'Next' });
    expect(readCard()).toBe(card_);
    expect(readList()).toBe(list);
    expect(rightBlocks()).toEqual([right]);
    expect(right).toHaveTextContent('You named support and finance.');
    expect(within(card_).getByText('1 of 3 found')).toBe(count);
    expect(within(list).getAllByRole('listitem')).toEqual(rows);
    const order = [count, ...rows, right];
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The closing sections arrive below what was already there.
    const after = closing();
    for (const el of Object.values(after)) {
      expect(el).not.toBeNull();
      expect(right.compareDocumentPosition(el!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect((await saved()).points[0].read!.found[0]).not.toBeNull();
    // The count was announced once, across the preview and the commit.
    watch.disconnect();
    expect(heard.filter((h) => h === '1 of 3 found')).toHaveLength(1);
  });

  test('a preview that falls back to the earlier read announces nothing again', async () => {
    const SAID_ = 'Support takes the first call and finance pays.';
    const scripted = new ScriptedProvider([read(MISS, 'Sales.'), read(HIT, SAID_)]);
    const provider: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: () => scripted.listModels(),
      structured: (req) => scripted.structured(req),
      // Fails once the preview has been shown.
      text: () => new Promise((_, reject) => setTimeout(() => reject(new Error('the acknowledgement call broke')), 50)),
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { user } = await mount(at('analyse'), [], provider);
    const heard: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) heard.push(n.textContent ?? '');
    });
    watch.observe(countStatus(), { childList: true, subtree: true });
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    await waitFor(() => expect(heard).toEqual(['0 of 3 found']));
    await send(user, SAID_);
    // The preview arrives and is announced; the call then fails and the earlier read comes back.
    await waitFor(() => expect(heard).toContain('1 of 3 found'));
    await screen.findByRole('alert');
    expect(within(readCard()).getByText('0 of 3 found')).toBeInTheDocument();
    watch.disconnect();
    expect(heard).toEqual(['0 of 3 found', '1 of 3 found']);
    warn.mockRestore();
  });

  test('after a failed acknowledgement the next reading is announced: 0 of 3, 1 of 3 (preview), then 0 of 3 for the retry that misses', async () => {
    const SAID_ = 'Support takes the first call and finance pays.';
    const scripted = new ScriptedProvider([read(MISS, 'Sales.'), read(HIT, SAID_), read(MISS, SAID_)]);
    const provider: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: () => scripted.listModels(),
      structured: (req) => scripted.structured(req),
      text: () => new Promise((_, reject) => setTimeout(() => reject(new Error('the acknowledgement call broke')), 50)),
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { user } = await mount(at('analyse'), [], provider);
    const heard: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) heard.push(n.textContent ?? '');
    });
    watch.observe(countStatus(), { childList: true, subtree: true });
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    await send(user, SAID_);
    await waitFor(() => expect(heard).toContain('1 of 3 found'));
    await screen.findByRole('alert');
    // The learner's words are back in the box; sending again is read as a miss.
    expect(answerBox()).toHaveValue(SAID_);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(crit(0).smaller_steps[0]);
    await waitFor(() => expect(heard).toEqual(['0 of 3 found', '1 of 3 found', '0 of 3 found']));
    watch.disconnect();
    warn.mockRestore();
  });

  test('on an answer that will be pressed, the extra question appears only once the call returns', async () => {
    const { provider, ctl } = heldAck([read([true, false, false], FIRST, ['offer-a-yes-if'])], 0);
    const { user } = await mount(atYesIf(), [], provider);
    await send(user, FIRST);
    await waitFor(() => expect(ctl.onText).toBeDefined());
    expect(within(readList()).getAllByRole('listitem').filter(isTick)).toHaveLength(1);
    expect(screen.queryByText(YES_IF.press!.question)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'One more question' })).toBeNull();
    act(() => ctl.answer!(ACK));
    expect(await screen.findByText(YES_IF.press!.question)).toBeInTheDocument();
    expect(within(readCard()).getByRole('heading', { name: 'One more question' })).toBeInTheDocument();
  });

  test('a refused acknowledgement never shows a letter of another script, and is cut back to its last sentence while the re-ask runs', async () => {
    const SAID_ = 'Support takes the first call and finance pays.';
    const FIRST = 'You named support and finance as the two teams who carry the cost.';
    const GLUED_ = `${FIRST} Report it to our tech팀 today.`;
    const scripted = new ScriptedProvider([read(HIT, SAID_)]);
    let n = 0;
    const ctl = {
      onText: undefined as ((d: string) => void) | undefined,
      first: undefined as ((v: string) => void) | undefined,
      second: undefined as ((v: string) => void) | undefined,
    };
    const provider: Provider = {
      id: 'scripted', model: 'scripted', listModels: () => scripted.listModels(), structured: (req) => scripted.structured(req),
      text: (req) => new Promise((r) => {
        const answer = (v: string) => r({ ok: true, value: v });
        if (n++ === 0) {
          ctl.onText = req.onText;
          ctl.first = answer;
        } else ctl.second = answer;
      }),
    };
    const { user } = await mount(at('analyse'), [], provider);
    await send(user, SAID_);
    await waitFor(() => expect(ctl.onText).toBeDefined());
    act(() => ctl.onText!(GLUED_));
    expect(rightBlocks()[0].textContent).toContain('Report it to our tech');
    expect(document.body.textContent).not.toContain('팀');
    await act(async () => ctl.first!(GLUED_));
    await waitFor(() => expect(ctl.second).toBeDefined());
    // The re-ask runs: what shows is the last finished sentence, with no fragment after it.
    expect(rightBlocks()[0].textContent).toContain(FIRST);
    expect(rightBlocks()[0].textContent).not.toContain('Report it');
    expect(document.body.textContent).not.toContain('팀');
    await act(async () => ctl.second!('You named support and finance.'));
    await waitFor(() => expect(screen.getAllByText(/^You named support and finance\./).length).toBeGreaterThan(0));
    expect(document.body.textContent).not.toContain('Report it');
  });

  test('the acknowledgement that closes the extra question streams inside the card, under the first one', async () => {
    const { provider, ctl } = heldAck([read([true, false, false], FIRST, ['offer-a-yes-if']), ack(ACK), reply(true, REPLY)], 1);
    const { user } = await mount(atYesIf(), [], provider);
    await send(user, FIRST);
    await screen.findByText(YES_IF.press!.question);
    await send(user, REPLY);
    await waitFor(() => expect(ctl.onText).toBeDefined());
    const STREAMED = 'Three times the fees come due on signing, which the draft does not mention anywhere yet. ';
    act(() => ctl.onText!(STREAMED));
    expect(rightBlocks()).toHaveLength(1);
    const right = rightBlocks()[0];
    expect(readCard().contains(right)).toBe(true);
    const paras = [...right.querySelectorAll('p')].map((p) => p.textContent);
    expect(paras).toEqual([ACK, STREAMED]);
    act(() => ctl.answer!(CLOSING));
    await screen.findByText(shown(CLOSING, 2));
    expect(rightBlocks()).toHaveLength(1);
    expect([...rightBlocks()[0].querySelectorAll('p')].map((p) => p.textContent)).toEqual([ACK, shown(CLOSING, 2)]);
  });

  const LADDER = 'Where this answer sits for this habit';
  const REASONING = 'The reasoning behind this question';
  const SAID = 'Support takes the first call and finance pays.';
  const ladder = () => screen.queryByRole('list', { name: LADDER });
  const marked = () => document.querySelectorAll('[aria-current="true"]');

  test("the ladder shows the card's three levels in its own words and marks this answer's rung, announced as current", async () => {
    const REASON = 'This answer named the teams once asked, and stopped short of the decision-maker.';
    const { user } = await mount(at('analyse'), [read(HIT, SAID, [], 'competent'), ack(`${ACKS[0]}\n\n${REASON}`)]);
    await send(user, SAID);
    await screen.findByText(shown(ACKS[0], 0));
    const rungs = within(ladder()!).getAllByRole('listitem');
    const levels = card(0).levels;
    expect(rungs.map((li) => li.textContent)).toEqual([
      `Novice${levels.novice}`,
      `CompetentThis answer${levels.competent}`,
      `Expert${levels.expert}`,
    ]);
    expect(rungs.map((li) => li.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    expect(marked()).toHaveLength(1);
    // The marked rung is filled with the bubble colour, as in the mockup; the others are not.
    expect(rungs.map((li) => li.getAttribute('style')?.includes('var(--bubble)') ?? false)).toEqual([false, true, false]);
    expect(screen.getAllByText('This answer')).toHaveLength(1);
    // The reason sits beneath the rungs.
    const reason = within(readCard()).getByText(REASON);
    expect(ladder()!.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(readCard()).queryByText('Not placed. Open to practice again.')).toBeNull();
  });

  test('a point closed by a reveal marks no rung and says it is open to practice again', async () => {
    const { user } = await mount(at('analyse'), [read(MISS, 'Sales.')]);
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    await user.click(screen.getByRole('button', { name: 'Show me' }));
    await screen.findByText(s.points[0].reveal, { exact: false });
    expect(within(ladder()!).getAllByRole('listitem')).toHaveLength(3);
    expect(marked()).toHaveLength(0);
    expect(screen.queryByText('This answer')).toBeNull();
    expect(within(readCard()).getByText('Not placed. Open to practice again.')).toBeInTheDocument();
    // The reveal line already carries the criterion's reasoning; the reasoning row is still offered.
    expect(screen.queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    expect(screen.getByRole('button', { name: REASONING })).toBeInTheDocument();
  });

  test('a point credited after a nudge never shows Expert, even when the model placed it there', async () => {
    const { user } = await mount(at('analyse'), [read(MISS, 'Sales.'), read(HIT, SAID, [], 'expert'), ack(ACKS[0])]);
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    await send(user, SAID);
    await screen.findByText(shown(ACKS[0], 0));
    const rungs = within(ladder()!).getAllByRole('listitem');
    expect(marked()).toHaveLength(1);
    const here = rungs.find((li) => li.getAttribute('aria-current') === 'true')!;
    expect(here.textContent).not.toContain('Expert');
    expect(rungs[2].getAttribute('aria-current')).toBeNull();
    expect(within(rungs[2]).queryByText('This answer')).toBeNull();
  });

  test('the ladder waits for the press to be answered', async () => {
    const { user } = await pressThenClose();
    expect(screen.getByRole('region', { name: 'What you got right' })).toBeInTheDocument();
    expect(ladder()).toBeNull();
    expect(screen.queryByText(LADDER)).toBeNull();
    expect(screen.queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    expect(screen.queryByRole('button', { name: REASONING })).toBeNull();
    await send(user, REPLY);
    await screen.findByText(shown(CLOSING, 2));
    expect(ladder()).not.toBeNull();
    expect(screen.getByRole('region', { name: 'What an expert adds' })).toBeInTheDocument();
  });

  test('What an expert adds is the criterion\'s reasoning from the card, labelled with the card\'s name and draft status, never model text', async () => {
    const PHRASE = 'quartz-heron-lattice';
    const { user } = await mount(at('analyse'), [read(HIT, SAID), ack(`You heard ${PHRASE} in the room.\n\nThis answer said ${PHRASE} up front.`)]);
    await send(user, SAID);
    await screen.findByText(shown(`You heard ${PHRASE} in the room.`, 0));
    const adds = screen.getByRole('region', { name: 'What an expert adds' });
    const paras = [...adds.querySelectorAll('p')].map((p) => p.textContent);
    expect(paras).toEqual([crit(0).reasoning, `From the habit card ${card(0).name}. Draft, not yet reviewed by an expert.`]);
    expect(adds.textContent).toBe(`What an expert adds${crit(0).reasoning}From the habit card ${card(0).name}. Draft, not yet reviewed by an expert.`);
    expect(adds.textContent).not.toContain(PHRASE);
    // The model's words are on the page, in the read, but not in the card's section.
    expect(readCard().textContent).toContain(PHRASE);
  });

  test('with the acknowledgement call failed, the fixed reason for how the point ended is shown', async () => {
    const { user } = await mount(at('analyse'), [read(HIT, SAID, [], 'competent'), { purpose: 'acknowledge', reply: { fail: 'network' } }]);
    await send(user, SAID);
    await screen.findByRole('button', { name: 'Next' });
    const reason = within(readCard()).getByText('This answer reached the key idea with no further question.');
    expect(ladder()!.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('the reasoning row is absent while the point is open and closed until asked for', async () => {
    const { user } = await mount(at('analyse'), [read(MISS, 'Sales.'), read(HIT, SAID), ack(ACKS[0])]);
    await send(user, 'Sales.');
    await screen.findByText(crit(0).nudge);
    expect(screen.queryByRole('button', { name: REASONING })).toBeNull();
    expect(document.body.textContent).not.toContain(crit(0).statement);
    await send(user, SAID);
    await screen.findByText(shown(ACKS[0], 0));
    const row = screen.getByRole('button', { name: REASONING });
    expect(readCard().contains(row)).toBe(true);
    expect(row).toHaveAttribute('aria-expanded', 'false');
    const panel = document.getElementById(row.getAttribute('aria-controls')!)!;
    expect(panel).not.toBeNull();
    expect(document.body.textContent).not.toContain(crit(0).statement);
    expect(screen.queryByText('What this point practices')).toBeNull();
    await user.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const text = panel.textContent!;
    const order = [
      'What this point practices',
      crit(0).statement,
      "The scenario's answer",
      s.points[0].reveal,
      'Key ideas',
      ...card(0).key_ideas,
      'Pitfalls',
      ...card(0).pitfalls.flatMap((p) => [p.sign, p.remedy]),
    ];
    const at_ = order.map((t) => text.indexOf(t));
    expect(at_.every((i) => i >= 0)).toBe(true);
    expect([...at_].sort((a, b) => a - b)).toEqual(at_);
    await user.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(panel.textContent).not.toContain(crit(0).statement);
  });
});

describe('the session panel', () => {
  const panel = () => screen.getByRole('list', { name: 'This session' });
  const rows = () => within(panel()).getAllByRole('listitem');
  /** A session in Analyze on point `n` (0-based), every earlier point closed by a reveal. */
  const onPoint = (n: number) => {
    let st = at('analyse');
    for (let i = 0; i < n; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
    return st;
  };

  test("a point's habit is unnamed until its first answer is read", async () => {
    const said = 'The date is when their quarter ends.';
    const { user } = await mount(onPoint(1), [read(MISS, said)]);
    // Point 2 is open with no read: its habit's name is nowhere in the document, nor the next point's.
    expect(rows()[1]).toHaveTextContent('Point 2');
    expect(document.body.textContent).not.toContain(card(1).name);
    expect(document.body.textContent).not.toContain(card(2).name);
    // The point before it, closed by a reveal with no read, is named.
    expect(rows()[0]).toHaveTextContent(card(0).name);
    await send(user, said);
    await screen.findByText(crit(1).nudge);
    expect(rows()[1]).toHaveTextContent(card(1).name);
    expect(screen.getByRole('heading', { name: `Analyze: Point 2 of 3 · practicing ${card(1).name}` })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(card(2).name);
  });

  test('the current point is marked with its running count', async () => {
    const said = 'Support takes the first call.';
    const { user } = await mount(at('analyse'), [read([false, true, false], said)]);
    expect(rows().map((r) => r.getAttribute('aria-current'))).toEqual(['step', null, null]);
    expect(rows()[0]).toHaveTextContent(/^Point 1\s*In progress$/);
    expect(rows()[1]).toHaveTextContent('Still to come');
    expect(rows()[2]).toHaveTextContent('Still to come');
    await send(user, said);
    await screen.findByText(crit(0).nudge);
    expect(rows()[0]).toHaveAttribute('aria-current', 'step');
    expect(rows()[0]).toHaveTextContent('In progress, 1 of 3 found');
  });

  test('a done point shows how it ended and its placement', async () => {
    const said = 'Support takes the first call and finance pays.';
    const { user } = await mount(at('analyse'), [read(HIT, said, [], 'expert'), ack(ACKS[0])]);
    await send(user, said);
    await screen.findByText(shown(ACKS[0], 0));
    expect(rows()[0]).toHaveTextContent(`${card(0).name}Found unaided · Expert`);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: "I'm not sure" }));
    expect(rows()[1]).toHaveTextContent(`${card(1).name}Shown · Open to practice again`);
    expect(rows()[0]).toHaveTextContent(`${card(0).name}Found unaided · Expert`);
    expect(rows().map((r) => r.getAttribute('aria-current'))).toEqual([null, 'step', null]);
  });

  test('habits touched outside the chain stay as an Also touched line, without the lantern', async () => {
    const said = 'Support takes the first call and finance pays.';
    // A reading may touch only this scenario's habits, so a habit outside the chain comes from the stored session.
    // Touched habits that are all the chain's own: no line, and no point named early.
    const first = await mount({ ...at('analyse'), touched: ['who-else-is-affected', 'why-now'] });
    expect(screen.queryByText(/Also touched/)).toBeNull();
    expect(document.body.textContent).not.toContain(card(0).name);
    first.view.unmount();
    // This scenario's content has no habit card outside its chain, so the test adds one.
    const elsewhere = { ...card(0), id: 'from-elsewhere', name: 'A habit from elsewhere' };
    const withElsewhere: Content = { ...content, habit: (id) => (id === elsewhere.id ? elsewhere : content.habit(id)) };
    const { user } = await mount(
      { ...at('analyse', 'guided', 'other'), touched: [elsewhere.id] },
      [read(HIT, said, ['who-else-is-affected', 'why-now']), ack(ACKS[0])],
      undefined,
      withElsewhere,
    );
    await send(user, said);
    await screen.findByText(shown(ACKS[0], 0));
    // The touched habit is shown to the learner: in the chain when it is a point's, otherwise on the line.
    expect(rows()[0]).toHaveTextContent(card(0).name);
    const line = screen.getByText(`Also touched: ${elsewhere.name}`);
    expect(line).toHaveStyle({ color: 'var(--ink)' });
    expect(line.outerHTML).not.toContain('lantern');
    // A touched habit that is a later point's stays unnamed.
    expect(document.body.textContent).not.toContain(card(1).name);
  });

  test('the facts found in Frame are listed in the Analyze panel, the same as in Advise', async () => {
    const fact = s.facts.find((f) => f.id === 'f-why')!.text;
    const { user, view } = await mount(at('frame'));
    await user.click(screen.getByRole('button', { name: /Why Friday\?/ }));
    await user.click(screen.getByRole('button', { name: "I'm ready" }));
    await screen.findByText(s.points[0].question);
    const aside = screen.getByRole('complementary');
    expect(within(within(aside).getByRole('list', { name: 'From your questions' })).getByText(fact)).toBeInTheDocument();
    view.unmount();

    await mount(at('analyse', 'guided', 'none'));
    expect(within(screen.getByRole('complementary')).getByText('Nothing found in Frame this time.')).toBeInTheDocument();
  });

  test('the panel follows the read in reading order', async () => {
    const said = 'Support takes the first call and finance pays.';
    const { user } = await mount(at('analyse'), [read(HIT, said), ack(ACKS[0])]);
    await send(user, said);
    const card_ = await screen.findByRole('region', { name: "The mentor's read" });
    expect(screen.getByRole('complementary').contains(panel())).toBe(true);
    expect(card_.compareDocumentPosition(panel()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Reflect: the session, read back', () => {
  const STANDING_MANY = "This is the AI mentor's reading of your answers.";
  const narrated = (reply: unknown): ScriptEntry => ({ purpose: 'reflect_narrative', reply });
  const readBack = () => screen.getByRole('table', { name: READ_BACK });
  /** The read-back rows shown (an unopened read is hidden), each as its habit and its cells' text, column names left out. */
  const shownText = (el: Element) => {
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove());
    copy.querySelectorAll('button').forEach((e) => e.remove());
    return (copy.textContent ?? '').trim();
  };
  const rowsShown = () =>
    within(readBack())
      .getAllByRole('row')
      .slice(1)
      .filter((r) => within(r).queryByRole('rowheader'))
      .map((r) => [shownText(within(r).getByRole('rowheader')), ...within(r).getAllByRole('cell').map(shownText)]);
  const name = (i: number) => card(i).name;
  const A = ['Support takes the first call and finance pays.', 'Their quarter closes on Friday.', 'Yes, if the breach cap is a stated, higher number.'];
  const whole = (answer: number, text: string) => ({ answer, start: 0, end: text.length, text });
  const q = (i: number) => ({ role: 'mentor' as const, text: s.points[i].question, kind: 'question' as const });

  /** At Reflect with a read on every point: unaided and placed Expert; shown; after a nudge, placed Expert by the model. */
  function reflectWithReads(id = 'sess'): SessionState {
    return {
      ...at('reflect', 'guided', id),
      touched: ['who-else-is-affected', 'offer-a-yes-if'],
      points: [
        {
          followUps: 0, help: [], outcome: 'unaided', done: true, pending: false,
          turns: [q(0), { role: 'learner', text: A[0] }, { role: 'mentor', text: ACKS[0], kind: 'acknowledge' }],
          read: { found: [whole(0, A[0]), null, null], placement: 'expert', reason: null, dropped: 0 },
        },
        {
          followUps: 2, help: ['nudge', 'smaller'], outcome: 'shown', done: true, pending: false,
          turns: [
            q(1),
            { role: 'learner', text: A[1] },
            { role: 'mentor', text: crit(1).nudge, kind: 'nudge' },
            { role: 'mentor', text: s.points[1].reveal, kind: 'reveal' },
          ],
          read: { found: [null, null, null], placement: null, reason: null, dropped: 0 },
        },
        {
          followUps: 1, help: ['nudge'], outcome: 'with_help', done: true, pending: false,
          turns: [q(2), { role: 'learner', text: A[2] }, { role: 'mentor', text: ACKS[1], kind: 'acknowledge' }],
          read: { found: [whole(0, A[2]), whole(0, A[2]), null], placement: 'expert', reason: null, dropped: 0 },
        },
      ],
    };
  }
  const EARLIER: HabitRecord[] = [
    { habit: 'who-else-is-affected', state: 'met', evidence: [{ sessionId: 'earlier', scenarioId: 'other', at: 1, outcome: 'shown', help: [], quote: '' }] },
  ];
  const MOVES = [`${name(0)}: Met to Practiced`, `${name(1)}: now on your map at Met`, `${name(2)}: now on your map at Practiced`];

  test("no cell of the table's How it ended column holds a digit, and the opened read of a credited row still shows its count", async () => {
    const base = reflectWithReads('nodigits');
    // Unaided, shown, and credited after a nudge and then pressed.
    const points = base.points.map((p, i) => (i === 2 ? { ...p, pressed: true as const } : p));
    await mount({ ...base, points }, [narrated('A short read.')]);
    const ended = within(readBack())
      .getAllByRole('row')
      .filter((r) => within(r).queryByRole('rowheader'))
      .map((r) => shownText(within(r).getAllByRole('cell')[0]));
    expect(ended).toEqual(['Found unaided', 'Shown', 'Found with help, one further question']);
    for (const cell of ended) expect(cell).not.toMatch(/\d/);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: `Show the read for ${name(0)}` }));
    const opened = screen.getByRole('region', { name: `The mentor's read for ${name(0)}` });
    expect(within(opened).getByText('1 of 3 found')).toBeInTheDocument();
  });

  test('Reflect opens with the narrative, the table and what moved; a failed narrative is simply absent', async () => {
    await store.saveHabits(EARLIER);
    const NARR = 'Your answers were strongest on who lives with the deal. Why the date matters stays open.';
    // A habit touched outside the chain whose card this build does not have: never shown by its id.
    const first = await mount({ ...reflectWithReads(), touched: ['who-else-is-affected', 'no-such-habit'] }, [narrated(NARR)]);
    const heading = screen.getByRole('heading', { name: READ_BACK, level: 2 });
    expect(document.activeElement).toBe(heading);
    // The narrative, in the mentor's voice, between the heading and the table.
    const line = screen.getByText(NARR);
    expect(line).toHaveAttribute('data-speaker', 'mentor');
    expect(heading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(readBack()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((await saved()).narrative).toBe(NARR);

    expect(within(readBack()).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Habit', 'How it ended', 'This answer', 'In your words']);
    expect(rowsShown()).toEqual([
      [name(0), 'Found unaided', 'Expert', A[0]],
      [name(1), 'Shown', 'Not placed', 'Open to practice again'],
      // A nudge caps the model's Expert at Competent.
      [name(2), 'Found with help', 'Competent', A[2]],
    ]);
    // The standing line sits under the table; what moved follows.
    const standing = screen.getByText(STANDING_MANY);
    expect(readBack().compareDocumentPosition(standing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(moved()).toEqual(MOVES);
    expect(document.body.textContent).not.toContain('no-such-habit');
    expect(screen.getByRole('heading', { name: 'What moved on your map' })).toBeInTheDocument();
    // The route table and the changed fact follow, unchanged; the chips are gone.
    expect(screen.getByRole('heading', { name: REFLECT_HEADING, level: 3 })).toBeInTheDocument();
    expect(readBack().compareDocumentPosition(routeTable()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Now change one fact.' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: "Habits you've practiced" })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Habits you met' })).toBeNull();
    first.view.unmount();

    // A failed narrative: no line, no error, the table stands alone, and it is not asked again.
    for (const reply of [{ fail: 'network' }, { fail: 'auth' }, '  ']) {
      const id = `failed-${JSON.stringify(reply).length}`;
      const m = await mount(reflectWithReads(id), [narrated(reply)]);
      expect(screen.queryByRole('alert')).toBeNull();
      // No line, and no empty region for one: nothing stands where the narrative would be.
      expect(screen.queryByRole('log', { name: 'The mentor on this session' })).toBeNull();
      expect(rowsShown()).toHaveLength(3);
      expect((await saved(id)).narrative).toBeNull();
      m.view.unmount();
      const again = await mount(await saved(id), [narrated('Should not be asked.')]);
      expect(again.provider.calls.filter((c) => c.purpose === 'reflect_narrative')).toHaveLength(0);
      again.view.unmount();
    }
  });

  test('a narrative of which nothing survives is not shown, and no heading stands in its place: Reflect', async () => {
    const m = await mount({ ...reflectWithReads('none-left'), narrative: null }, []);
    expect(screen.queryByRole('log', { name: 'The mentor on this session' })).toBeNull();
    // The read-back's heading heads its table, which is there; nothing is added where the narrative would be.
    expect(screen.getByRole('heading', { name: READ_BACK })).toBeInTheDocument();
    expect(rowsShown()).toHaveLength(3);
    expect(m.provider.calls).toEqual([]);
  });

  test('a finished session stored with no narrative field draws no empty region where one would be', async () => {
    const stored = { ...reflectWithReads('done-no-field'), stage: 'done' as const };
    delete (stored as { narrative?: unknown }).narrative;
    const m = await mount(stored, []);
    expect(screen.getByRole('heading', { name: READ_BACK })).toBeInTheDocument();
    expect(screen.queryByRole('log', { name: 'The mentor on this session' })).toBeNull();
    expect(m.provider.calls).toEqual([]);
  });

  test('a row offers its read exactly when its cells show one', async () => {
    const legacy = reflectWithReads('legacy');
    delete legacy.points[0].read;
    const unchecked = reflectWithReads('unchecked');
    unchecked.points[0] = { ...unchecked.points[0], read: { found: [null, null, null], placement: 'expert', reason: null, dropped: 1 } };
    // Point 1: a credited point whose credit predates its read (none at all, or none with checked words);
    // point 2: revealed, with a read; point 3: credited, with a read.
    for (const st of [legacy, unchecked]) {
      const m = await mount(st, [narrated('A short read.')]);
      const offered = within(readBack())
        .getAllByRole('row')
        .filter((r) => within(r).queryByRole('rowheader'))
        // The cells show a read through a placement or the words that earned it (the count is not in the table).
        .map((r) => [shownText(within(r).getAllByRole('cell')[1]) !== 'Not placed' || shownText(within(r).getAllByRole('cell')[2]) !== '', within(r).queryByRole('button') !== null]);
      expect(offered).toEqual([
        [false, false],
        [true, true],
        [true, true],
      ]);
      m.view.unmount();
    }
  });

  test('a moved-on point with a read is offered its read though its cells show nothing that marks one', async () => {
    const st = reflectWithReads('movedon');
    // Moved on, not assessed: done, no outcome, the reading found something.
    st.points[0] = { ...st.points[0], outcome: null, read: { found: [whole(0, A[0]), null, null], placement: 'expert', reason: null, dropped: 0 } };
    await mount(st, [narrated('A short read.')]);
    const row = within(readBack()).getAllByRole('row').filter((r) => within(r).queryByRole('rowheader'))[0];
    const cells = within(row).getAllByRole('cell').map(shownText);
    // Pinned on purpose: a moved-on point is never placed and quotes no words (nothing was assessed),
    // so the cells cannot show its read; the row still opens to what the reading found.
    expect(cells).toEqual(['Moved on, not assessed', 'Not placed', '']);
    expect(within(row).queryByRole('button')).not.toBeNull();
  });

  test('the How it ended cells hold no digit for a pressed-unaided point and a moved-on point either', async () => {
    const base = reflectWithReads('nodigits2');
    const points = base.points.map((p, i) =>
      i === 0
        ? { ...p, pressed: true as const }
        : i === 1
          ? { ...p, outcome: null, read: { found: [whole(0, A[1]), null, null], placement: 'novice' as const, reason: null, dropped: 0 } }
          : p,
    );
    await mount({ ...base, points }, [narrated('A short read.')]);
    const ended = within(readBack())
      .getAllByRole('row')
      .filter((r) => within(r).queryByRole('rowheader'))
      .map((r) => shownText(within(r).getAllByRole('cell')[0]));
    expect(ended).toEqual(['Found, one further question', 'Moved on, not assessed', 'Found with help']);
    for (const cell of ended) expect(cell).not.toMatch(/\d/);
  });

  test('the opened read is named for its habit, and the narrative region is busy only while it arrives', async () => {
    let answer!: (r: { ok: true; value: string }) => void;
    const scripted = new ScriptedProvider([]);
    const provider: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: () => scripted.listModels(),
      structured: (req) => scripted.structured(req),
      text: () => new Promise((r) => (answer = r)),
    };
    const { user } = await mount(reflectWithReads(), [], provider);
    const region = screen.getByRole('log', { name: 'The mentor on this session' });
    await waitFor(() => expect(region).toHaveAttribute('aria-busy', 'true'));
    answer({ ok: true, value: 'A short read.' });
    await screen.findByText('A short read.');
    await waitFor(() => expect(region).not.toHaveAttribute('aria-busy', 'true'));

    await user.click(screen.getByRole('button', { name: `Show the read for ${name(0)}` }));
    const cell = screen.getByRole('cell', { name: `The read for ${name(0)}` });
    // Reflect can hold several reads: each region says whose it is; the heading text is the same.
    const opened = within(cell).getByRole('region', { name: `The mentor's read for ${name(0)}` });
    expect(within(opened).getByRole('heading', { name: "The mentor's read" })).toBeInTheDocument();
  });

  test('while the narrative streams, a question in it never shows, and an unfinished sentence waits', async () => {
    let answer!: (r: { ok: true; value: string }) => void;
    let onText!: (d: string) => void;
    const scripted = new ScriptedProvider([]);
    const provider: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: () => scripted.listModels(),
      structured: (req) => scripted.structured(req),
      text: (req) => {
        onText = req.onText!;
        return new Promise((r) => (answer = r));
      },
    };
    await mount(reflectWithReads(), [], provider);
    const region = screen.getByRole('log', { name: 'The mentor on this session' });
    await waitFor(() => expect(onText).toBeDefined());
    const seen: string[] = [];
    // The first characters are held back (80, ruling 14) so a praise opener can come off before it is read.
    for (const d of ['Support and finance were both named in the answer, ', 'and that is what the first point asked for. ', 'Which part ', 'next? ', 'The cap ', 'stays open.']) {
      act(() => onText(d));
      seen.push(region.textContent ?? '');
    }
    // The unfinished first sentence waits; once the next one begins it shows, before the last one
    // arrives. (A stop is a sentence end only before a word not in lower case, so "U.S. law" is one
    // sentence: the end is known when the next sentence starts.)
    expect(seen[0]).not.toContain('Support');
    expect(seen[1]).not.toContain('Support');
    expect(seen[2]).toContain('Support and finance were both named in the answer, and that is what the first point asked for.');
    for (const t of seen) {
      expect(t).not.toContain('Which part');
      expect(t).not.toContain('?');
    }
    answer({ ok: true, value: 'Support and finance were both named in the answer, and that is what the first point asked for. Which part next? The cap stays open.' });
    await screen.findByText('Support and finance were both named in the answer, and that is what the first point asked for. The cap stays open.');
  });

  test('a point shown with no answer read keeps its row, Shown and Open to practice again, and opens to its labels', async () => {
    const st = reflectWithReads();
    st.points[1] = { ...st.points[1], turns: [q(1), { role: 'mentor', text: s.points[1].reveal, kind: 'reveal' }] };
    delete st.points[1].read;
    const { user } = await mount(st, [narrated('A short read.')]);
    expect(rowsShown()[1]).toEqual([name(1), 'Shown', 'Not placed', 'Open to practice again']);
    await user.click(screen.getByRole('button', { name: `Show the read for ${name(1)}` }));
    const opened = screen.getByRole('region', { name: `The mentor's read for ${name(1)}` });
    expect(within(opened).getAllByText('Shown to you')).toHaveLength(s.points[1].notices.length);
    expect(within(opened).getByText('Not placed. Open to practice again.')).toBeInTheDocument();
    expect(within(opened).getByRole('button', { name: 'The reasoning behind this question' })).toBeInTheDocument();
    expect(opened.textContent).not.toMatch(/This is the AI mentor's reading/);
    // A point with a real read keeps its standing line.
    await user.click(screen.getByRole('button', { name: `Show the read for ${name(0)}` }));
    expect(within(screen.getByRole('region', { name: `The mentor's read for ${name(0)}` })).getByText("This is the AI mentor's reading of your answer.")).toBeInTheDocument();
  });

  test('the changed fact does not wait for the narrative: sending cancels it, and it is left out for this visit', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const scripted = new ScriptedProvider([{ purpose: 'variant', reply: { note: VARIANT } }]);
    const provider: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: () => scripted.listModels(),
      structured: (req) => scripted.structured(req),
      // The narrative never answers by itself; it ends only when cancelled.
      text: (req) => {
        signals.push(req.signal);
        return new Promise((r) => req.signal?.addEventListener('abort', () => r({ ok: false, reason: 'cancelled', message: 'cancelled' })));
      },
    };
    const { user } = await mount(reflectWithReads(), [], provider);
    await waitFor(() => expect(signals).toHaveLength(1));
    const box = screen.getByRole('textbox', { name: 'Your answer to the changed fact' });
    expect(box).toBeEnabled();
    await user.type(box, 'No. Patient records change the risk.');
    const sendButton = screen.getByRole('button', { name: 'Send' });
    expect(sendButton).toBeEnabled();
    await user.click(sendButton);
    expect(signals[0]!.aborted).toBe(true);
    expect(await screen.findByText(VARIANT)).toBeInTheDocument();
    expect(scripted.calls.map((c) => c.purpose)).toEqual(['variant']);
    // No narrative shows, and it is not asked again in this visit.
    expect(within(screen.getByRole('log', { name: 'The mentor on this session' })).queryAllByText(/./)).toHaveLength(0);
    expect(signals).toHaveLength(1);
    const st = await saved();
    expect(st.variantNote).toBe(VARIANT);
    expect(st.narrative).toBeUndefined();
  });

  test('a narrative that never answers does not keep the session from finishing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const never = neverAnswers();
      const saveHabits = vi.spyOn(store, 'saveHabits');
      const { onExit } = await mount(reflectWithReads(), [], never.provider);
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      expect(await screen.findByText('The mentor is reading…')).toBeInTheDocument();
      expect(never.signals).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: 'Done for now' }));
      await vi.advanceTimersByTimeAsync(FINISH_WAIT_MS + 100);
      await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
      expect(never.signals[0]!.aborted).toBe(true);
      const st = await saved();
      expect(st.stage).toBe('done');
      expect(st.narrative).toBeUndefined();
      expect(saveHabits).toHaveBeenCalledTimes(1);
      const records = saveHabits.mock.calls[0][0] as HabitRecord[];
      for (const r of records) expect(r.evidence.filter((e) => e.sessionId === 'sess')).toHaveLength(1);
      expect(st.map).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  test('each row opens to that point’s full read, by keyboard too', async () => {
    const { user } = await mount(reflectWithReads(), [narrated('A short read.')]);
    expect(screen.queryByRole('region', { name: /^The mentor's read/ })).toBeNull();
    for (let i = 0; i < 3; i++) {
      const button = screen.getByRole('button', { name: `Show the read for ${name(i)}` });
      expect(button).toHaveAttribute('aria-expanded', 'false');
      const panel = document.getElementById(button.getAttribute('aria-controls')!)!;
      expect(panel).not.toBeNull();
      expect(within(panel).queryByRole('region', { hidden: true })).toBeNull();
      button.focus();
      await user.keyboard('{Enter}');
      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(document.activeElement).toBe(button);
      const card_ = within(panel).getByRole('region', { name: `The mentor's read for ${name(i)}` });
      // The same closed read as in Analyze: the checklist, the ladder, the reasoning row.
      expect(within(card_).getByRole('list', { name: 'What this answer showed' })).toBeInTheDocument();
      expect(within(card_).getByRole('heading', { name: 'Where this answer sits for this habit' })).toBeInTheDocument();
      expect(within(card_).getByRole('button', { name: 'The reasoning behind this question' })).toBeInTheDocument();
      if (i === 1) {
        // Shown: what was shown, no "What you got right", no "What an expert adds".
        expect(within(card_).getAllByText('Shown to you')).toHaveLength(3);
        expect(within(card_).queryByText('What you got right')).toBeNull();
        expect(within(card_).queryByText('What an expert adds')).toBeNull();
      } else {
        expect(within(card_).getByText(s.points[i].notices[0].label)).toBeInTheDocument();
        expect(within(card_).getByText(i === 0 ? ACKS[0] : ACKS[1])).toBeInTheDocument();
        expect(within(card_).getByText('What an expert adds')).toBeInTheDocument();
      }
      // Space closes it again, and focus stays.
      await user.keyboard(' ');
      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(within(panel).queryByRole('region', { hidden: true })).toBeNull();
      expect(document.activeElement).toBe(button);
    }
  });

  test('the map is snapshotted when the session finishes and shown from the snapshot after', async () => {
    await store.saveHabits(EARLIER);
    const first = await mount(reflectWithReads(), [narrated('A short read.')]);
    expect(moved()).toEqual(MOVES);
    await first.user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(first.onExit).toHaveBeenCalledTimes(1));
    const done = await saved();
    expect(done.stage).toBe('done');
    expect(done.map).toEqual([
      { habit: 'who-else-is-affected', before: 'met', after: 'practised' },
      { habit: 'why-now', before: null, after: 'met' },
      { habit: 'offer-a-yes-if', before: null, after: 'practised' },
    ]);
    first.view.unmount();

    // The records move on (here, a later session repeats a habit); the finished session still shows its own moves.
    const later = (await store.getHabits<HabitRecord>()).map((r) => ({ ...r, state: 'repeated' as const }));
    await store.saveHabits(later);
    const again = await mount(done);
    expect(moved()).toEqual(MOVES);
    expect(again.provider.calls).toHaveLength(0);
    again.view.unmount();

    // A session finished before the map was kept shows no moves at all.
    const { map: _gone, ...before } = { ...done, id: 'old-done' };
    await mount(before);
    expect(rowsShown()).toHaveLength(3);
    expect(screen.queryByRole('heading', { name: 'What moved on your map' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'What moved on your map' })).toBeNull();
  });

  test('no percentage or score appears on any session screen across a full scripted session', async () => {
    const strings = (v: unknown): string[] =>
      typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
    const typed = [
      'We could start by checking who pays.',
      'Their quarter closes on Friday and the deal counts.',
      'We could just say no to them.',
      'Yes, if the contract confirms no personal data.',
      'Cap it at three times the annual fees.',
      'Short answer: yes, if the breach cap is a stated sum.',
      'No. Patient records change the risk.',
    ];
    // Every string the scenario and its cards hold, and every learner text typed; single words are
    // left in, so deleting them cannot join a number to a word.
    // A fact is also shown behind Reflect's leads for one the learner never saw (copy batch 3, C1 and C2): still the scenario's own words.
    const leads = s.facts.flatMap((f) => [withFact(WOULD_HAVE_TOLD, f.text), withFact(ALSO_RESTS_ON, f.text)]);
    const known = [...new Set([...strings(s), ...s.points.flatMap((p) => strings(content.habit(p.habit))), ...typed, ...leads])]
      .filter((x) => /\S\s+\S/.test(x))
      .sort((a, b) => b.length - a.length);
    const PERCENT = /\d\s*%|%\s*\d|\bper\s?cent/i;
    let screens = 0;
    const check = () => {
      screens++;
      // The page's text node by node, kept apart, so a counter's "300" never runs into the next line's "3".
      const nodes: string[] = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push(n.textContent ?? '');
      let rest = nodes.join('\n');
      for (const k of known) rest = rest.split(k).join('\n');
      expect(rest).not.toMatch(/%|percent|\bscore|\brank|\bstreak|\bpoints? scored/i);
      // "Point 2 of 3", "2 of 3 found", and the character counters of the answer and own-question boxes.
      for (const m of rest.matchAll(/\d+\s*(?:of|\/)\s*\d+/g)) expect(m[0]).toMatch(/^\d+ of \d+$|^\d+ \/ (?:1500|300)$/);
      // And element by element: no text the page renders reads as a share unless it is the scenario's own.
      for (const text of nodes.map((x) => x.trim())) {
        if (PERCENT.test(text)) expect(known.some((k) => k.includes(text)), `rendered: "${text}"`).toBe(true);
      }
    };
    const YES_IF_ACK = 'You named a condition Northwind can meet: that is offering a yes-if.';
    const { user } = await mount(at('frame'), [
      read(HIT, typed[1], ['why-now']),
      ack('You tied Friday to the quarter.'),
      read(MISS, typed[2]),
      read([true, false, false], typed[3], ['offer-a-yes-if']),
      ack(YES_IF_ACK),
      { purpose: 'read_answer', reply: { supplies: true, quote: firstWords(typed[4], 4) } },
      ack('Three times the fees is a number finance can plan for.'),
      { purpose: 'draft_note', reply: { note: NOTE } },
      narrated('Your answers were strongest on why the date matters. Who else is affected stays open.'),
      { purpose: 'variant', reply: { note: VARIANT } },
    ]);
    // Frame.
    check();
    await user.click(screen.getByRole('button', { name: /Why Friday\?/ }));
    check();
    await user.click(screen.getByRole('button', { name: "I'm ready" }));
    // Point 1: an answer typed, then a reveal.
    await screen.findByText(s.points[0].question);
    await user.type(answerBox(), typed[0]);
    check();
    await user.clear(answerBox());
    for (let i = 0; i < 3; i++) {
      await user.click(screen.getByRole('button', { name: "I'm not sure" }));
      check();
    }
    await user.click(screen.getByRole('button', { name: 'Next' }));
    // Point 2: credited.
    await screen.findByText(s.points[1].question);
    await send(user, typed[1]);
    await screen.findByText(shown('You tied Friday to the quarter.', 1));
    check();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    // Point 3: a miss and a nudge, then credited and pressed, then the reply.
    await screen.findByText(s.points[2].question);
    await send(user, typed[2]);
    await screen.findByText(crit(2).nudge);
    check();
    await send(user, typed[3]);
    await screen.findByText(s.points[2].press!.question);
    check();
    await send(user, typed[4]);
    await screen.findByText(shown('Three times the fees is a number finance can plan for.', 2));
    check();
    await user.click(screen.getByRole('button', { name: 'The reasoning behind this question' }));
    check();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    // Advise.
    await user.type(await screen.findByRole('textbox', { name: 'Your reply to Dana' }), typed[5]);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(NOTE);
    check();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    // Reflect, with every row and every reasoning row opened.
    await screen.findByRole('table', { name: READ_BACK });
    await narrativeSettled();
    check();
    // Changed in the final fix wave: point 1 was shown after "I'm not sure" alone, with no answer
    // read, and it now opens to its labels like the other two (it used to have no read to open).
    const rowButtons = screen.getAllByRole('button', { name: /^Show the read for / });
    expect(rowButtons.map((b) => b.getAttribute('aria-label'))).toEqual([0, 1, 2].map((i) => `Show the read for ${name(i)}`));
    for (const b of rowButtons) {
      await user.click(b);
      check();
    }
    for (const b of screen.getAllByRole('button', { name: 'The reasoning behind this question' })) {
      await user.click(b);
      check();
    }
    expect(screen.getAllByRole('region', { name: /^The mentor's read for / })).toHaveLength(3);
    await user.type(screen.getByRole('textbox', { name: 'Your answer to the changed fact' }), typed[6]);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(VARIANT);
    check();
    expect(screens).toBe(20); // two more since the final fix wave: point 1's read and its reasoning row open too
  });

  test('a session stored before this change opens and can be finished', async () => {
    const OLD_1 = 'Support takes the first call and finance pays for the breach.';
    const OLD_2 = 'The quarter closes on Friday so the deal counts this quarter.';
    // The M1 shape, written out: no read, pressed, narrative or map anywhere.
    const stored = {
      id: 'm1',
      scenarioId: s.id,
      level: 'guided',
      stage: 'analyse',
      asked: [{ question: 'Why Friday?', fact: 'f-why', reply: s.facts.find((f) => f.id === 'f-why')!.text }],
      points: [
        {
          followUps: 0,
          help: [],
          outcome: 'unaided',
          done: true,
          pending: false,
          turns: [
            { role: 'mentor', text: s.points[0].question, kind: 'question' },
            { role: 'learner', text: OLD_1 },
            { role: 'mentor', text: ACKS[0], kind: 'acknowledge' },
          ],
        },
        {
          followUps: 1,
          help: ['nudge'],
          outcome: null,
          done: false,
          pending: true,
          turns: [
            { role: 'mentor', text: s.points[1].question, kind: 'question' },
            { role: 'learner', text: OLD_2 },
            { role: 'mentor', text: crit(1).nudge, kind: 'nudge' },
          ],
        },
        { followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [] },
      ],
      current: 1,
      touched: ['who-else-is-affected'],
      draft: null,
      notes: [],
      revised: false,
      variantReply: null,
      variantNote: null,
      startedAt: 1,
      updatedAt: 2,
    };
    for (const key of ['read', 'pressed', 'narrative', 'map']) expect(JSON.stringify(stored)).not.toContain(`"${key}"`);
    const NOW = 'Because their quarter ends then.';
    const saveHabits = vi.spyOn(store, 'saveHabits');
    const { user, onExit } = await mount(stored as SessionState, [
      // The reading credits the key specific in the earlier answer's own words, and places it Expert.
      {
        purpose: 'read_answer',
        reply: {
          specifics: [{ shown: true, quote: firstWords(OLD_2, 5) }, { shown: false, quote: '' }, { shown: false, quote: '' }],
          gap: 'none',
          touched: [],
          placement: 'expert',
        },
      },
      ack('You tied Friday to the quarter.'),
      { purpose: 'draft_note', reply: { note: NOTE } },
      narrated('A short read.'),
    ]);
    // It resumes at point 2, ready for an answer.
    expect(await screen.findByText(s.points[1].question)).toBeInTheDocument();
    expect(answerBox()).toBeEnabled();
    await send(user, NOW);
    expect(await screen.findByText(shown('You tied Friday to the quarter.', 1))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText(s.points[2].question)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show me' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(await screen.findByRole('textbox', { name: 'Your reply to Dana' }), 'Short answer: yes, if.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(NOTE);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('table', { name: READ_BACK });
    await narrativeSettled('m1');

    const rows = rowsShown();
    // Point 1 predates the read: how it ended, no rung, no words, nothing to open.
    expect(rows[0]).toEqual([name(0), 'Found unaided', 'Not placed', '']);
    expect(screen.queryByRole('button', { name: `Show the read for ${name(0)}` })).toBeNull();
    // Point 2 was credited after the nudge, from the earlier answer's words: Competent at most.
    expect(rows[1]).toEqual([name(1), 'Found with help', 'Competent', firstWords(OLD_2, 5)]);
    // Point 3 was shown before any answer: no read, so no count. Changed in the final fix wave: it
    // still opens, to every label marked Shown to you (it used to have nothing to open).
    expect(rows[2]).toEqual([name(2), 'Shown', 'Not placed', 'Open to practice again']);
    await user.click(screen.getByRole('button', { name: `Show the read for ${name(2)}` }));
    const shownRead = screen.getByRole('region', { name: `The mentor's read for ${name(2)}` });
    expect(within(shownRead).getAllByText('Shown to you')).toHaveLength(s.points[2].notices.length);
    expect(within(shownRead).getByText(`0 of ${s.points[2].notices.length} found`)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    const done = await saved('m1');
    expect(done.stage).toBe('done');
    expect(saveHabits).toHaveBeenCalledTimes(1);
    const records = await store.getHabits<HabitRecord>();
    // Point 2 was credited after one nudge, so it is practiced; point 3 was shown, so it is met.
    expect(Object.fromEntries(records.map((r) => [r.habit, r.state]))).toEqual({
      'who-else-is-affected': 'practised',
      'why-now': 'practised',
      'offer-a-yes-if': 'met',
    });
    for (const r of records) expect(r.evidence.filter((e) => e.sessionId === 'm1')).toHaveLength(1);
    expect(done.map).toEqual([
      { habit: 'who-else-is-affected', before: null, after: 'practised' },
      { habit: 'why-now', before: null, after: 'practised' },
      { habit: 'offer-a-yes-if', before: null, after: 'met' },
    ]);
  });
});

test("when a session's cards cannot be loaded the session screen says so, offers Try again and Back to Home, and a second try that succeeds opens the session", async () => {
  expect(CARDS_FAILED).toBe("This scenario's teaching cards could not be loaded. Check your connection, then try again.");
  await store.saveSession(at('analyse'));
  const before = await saved();
  let failures = 1;
  const { catalog, fetched } = catalogFromRaw(rawTestContent(), async (file, plain) => {
    if (failures > 0) {
      failures--;
      throw new Error('offline');
    }
    return plain(file);
  });
  const onExit = vi.fn();
  const user = userEvent.setup({ delay: null });
  render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" onExit={onExit} />);
  expect(await screen.findByText(CARDS_FAILED)).toBeInTheDocument();
  // No session is shown on cards that were not loaded and checked, and nothing saved has changed.
  expect(screen.queryByRole('button', { name: 'Done for now' })).toBeNull();
  expect(screen.queryByText(s.points[0].question)).toBeNull();
  expect(screen.getByRole('button', { name: 'Back to Home' })).toBeEnabled();
  const retry = screen.getByRole('button', { name: 'Try again' });
  await waitFor(() => expect(retry).toHaveFocus());
  expect(await saved()).toEqual(before);
  const tries = fetched.length;
  await user.click(retry);
  expect(await screen.findByRole('button', { name: 'Done for now' })).toBeInTheDocument();
  expect(await screen.findByText(s.points[0].question)).toBeInTheDocument();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
  // The second try fetched only the card that had failed: the ones that arrived were kept.
  expect(fetched.length).toBe(tries + 1);
  expect(onExit).not.toHaveBeenCalled();
  cleanup();

  // Back to Home leaves, and changes nothing.
  const down = catalogFromRaw(rawTestContent(), async () => {
    throw new Error('offline');
  });
  render(<SessionView store={store} catalog={down.catalog} provider={new ScriptedProvider([])} sessionId="sess" onExit={onExit} />);
  await user.click(await screen.findByRole('button', { name: 'Back to Home' }));
  expect(onExit).toHaveBeenCalledTimes(1);
});

describe('a session on the cards it is waiting for', () => {
  test('while a session\'s cards load, a status line says so and holds focus, then the session opens', async () => {
    expect(GETTING_READY).toBe('Getting this scenario ready…');
    await store.saveSession(at('analyse'));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { catalog } = catalogFromRaw(rawTestContent(), async (file, plain) => {
      await gate;
      return plain(file);
    });
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
    // From the first frame the route shows something, and focus is on it, never on the page body.
    expect(document.activeElement).not.toBe(document.body);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(GETTING_READY);
    expect(status).toHaveFocus();
    // The store answers and the fetch is still out: the line stays, with focus.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByRole('status')).toHaveTextContent(GETTING_READY);
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.queryByRole('button', { name: 'Done for now' })).toBeNull();
    release();
    expect(await screen.findByText(s.points[0].question)).toBeInTheDocument();
    expect(screen.queryByText(GETTING_READY)).toBeNull();
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-stage-heading'));
  });

  test('during Try again the failure screen stays, Try again is disabled, and the waiting line holds focus until it settles', async () => {
    await store.saveSession(at('analyse'));
    let phase: 'fail' | 'wait' = 'fail';
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { catalog } = catalogFromRaw(rawTestContent(), async (file, plain) => {
      if (phase === 'fail') throw new Error('offline');
      await gate;
      return plain(file);
    });
    const user = userEvent.setup({ delay: null });
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await waitFor(() => expect(retry).toHaveFocus());
    expect(screen.queryByText(GETTING_READY)).toBeNull();
    phase = 'wait';
    await user.click(retry);
    // The failure screen stays up while the retry is out: Try again disabled, the waiting line under it, with focus.
    expect(screen.getByText(CARDS_FAILED)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back to Home' })).toBeEnabled();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(GETTING_READY);
    expect(screen.getByRole('button', { name: 'Try again' }).compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(status).toHaveFocus());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByText(CARDS_FAILED)).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
    release();
    expect(await screen.findByText(s.points[0].question)).toBeInTheDocument();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-stage-heading'));
  });

  test('a retry that fails again puts the failure screen back as it was, Try again usable and focused', async () => {
    await store.saveSession(at('analyse'));
    let release!: () => void;
    let gate = Promise.resolve();
    const { catalog } = catalogFromRaw(rawTestContent(), async () => {
      await gate;
      throw new Error('offline');
    });
    const user = userEvent.setup({ delay: null });
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    gate = new Promise<void>((r) => (release = r));
    await user.click(retry);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus());
    expect(screen.queryByText(GETTING_READY)).toBeNull();
  });

  test.each([
    ['the session record is gone', (st: Store) => vi.spyOn(st, 'getSession').mockResolvedValue(undefined)],
    ['the store rejects', (st: Store) => vi.spyOn(st, 'getSession').mockRejectedValue(new Error('locked'))],
  ])('a Try again that ends with %s shows could not be found, not the failure screen', async (_what, breakStore) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.saveSession(at('analyse'));
    const { catalog } = catalogFromRaw(rawTestContent(), async () => {
      throw new Error('offline');
    });
    const user = userEvent.setup({ delay: null });
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await waitFor(() => expect(retry).toHaveFocus());
    breakStore(store);
    await user.click(retry);
    expect(await screen.findByText('This session could not be found.')).toBeInTheDocument();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    expect(screen.queryByText(CARDS_UNUSABLE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText(GETTING_READY)).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Back to Home' })).toHaveFocus());
  });
});

describe('two ways a session’s cards can fail', () => {
  type Fault = (file: string, body: Record<string, unknown>) => unknown;
  const offline = () => {
    throw new Error('offline');
  };
  const onWhyNow =
    (f: (body: Record<string, unknown>) => unknown): Fault =>
    (file, body) =>
      file === 'why-now.json' ? f(body) : body;
  const catalogWith = (fault: Fault) =>
    catalogFromRaw(rawTestContent(), async (file, plain) => fault(file, (await plain(file)) as Record<string, unknown>));
  /** A stored written scenario whose first point names a habit no catalog has. */
  const ghost = () => {
    const g = writtenScenario('g-ghost');
    g.points[0] = { ...g.points[0], habit: 'no-such-habit' };
    return g;
  };
  // Cards that arrived and cannot be used: trying again cannot help.
  const CHECK_CASES: [string, Fault, 'seed' | 'ghost'][] = [
    ['a card body fails the schema', onWhyNow((b) => ({ ...b, name: '' })), 'seed'],
    ['a card body is another card', onWhyNow((b) => ({ ...b, id: 'offer-a-yes-if' })), 'seed'],
    ['the scenario fails its check on sound cards', onWhyNow((b) => ({ ...b, criteria: (b.criteria as { id: string }[]).filter((c) => c.id !== 'what-date-is-for') })), 'seed'],
    ['a stored scenario names a habit the catalog does not have', (_f, b) => b, 'ghost'],
  ];
  // Cards that could not be fetched (alone, or beside one that arrived and failed): trying again may help.
  const FETCH_CASES: [string, Fault][] = [
    ['a card cannot be fetched', onWhyNow(offline)],
    ['one card cannot be fetched and another fails its checks', (file, b) => (file === 'why-now.json' ? offline() : file === 'offer-a-yes-if.json' ? { ...b, name: '' } : b)],
  ];
  const raw = async (id = 'sess') => JSON.stringify(await store.getSession<SessionState>(id));
  /** The stored session as `before` (its JSON), marked as one that cannot open, with nothing else changed. */
  const markedFrom = (before: string) => JSON.stringify({ ...JSON.parse(before), cannotOpen: true });
  const saveFor = async (which: 'seed' | 'ghost') => {
    if (which === 'seed') return store.saveSession(at('analyse'));
    const g = ghost();
    await store.saveScenario(g);
    const onGhost: SessionState = { ...at('analyse'), scenarioId: g.id };
    return store.saveSession(onGhost);
  };

  test("when a session's cards arrive and cannot be used the screen says so, offers no Try again, and marks the stored session as one that cannot open, changing nothing else", async () => {
    expect(CARDS_UNUSABLE).toBe("Part of this scenario's material could not be used.");
    expect(CARDS_UNUSABLE_DETAIL).toBe(
      "This is a fault in the app's content, not in your connection, and trying again will not fix it. Your progress is as you left it. You can go back and start a different scenario.",
    );
    for (const [what, fault, which] of CHECK_CASES) {
      await saveFor(which);
      const before = await raw();
      const storedScenario = which === 'ghost' ? JSON.stringify(await store.getScenario('g-ghost')) : null;
      const onExit = vi.fn();
      const user = userEvent.setup({ delay: null });
      const { catalog } = catalogWith(fault);
      render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" onExit={onExit} />);
      // From the moment the session route shows, focus never rests on nothing.
      const watch = focusWatch();
      const alert = await screen.findByRole('alert');
      expect(within(alert).getByRole('heading', { name: CARDS_UNUSABLE }), what).toBeInTheDocument();
      expect(alert, what).toHaveTextContent(`${CARDS_UNUSABLE}${CARDS_UNUSABLE_DETAIL}`);
      expect(screen.queryByRole('button', { name: 'Try again' }), what).toBeNull();
      const home = screen.getByRole('button', { name: 'Back to Home' });
      await waitFor(() => expect(home, what).toHaveFocus());
      // No session is shown, no waiting line stays, and the stored session changed only by its mark.
      expect(screen.queryByRole('button', { name: 'Done for now' }), what).toBeNull();
      expect(screen.queryByText(s.points[0].question), what).toBeNull();
      expect(screen.queryByText(GETTING_READY), what).toBeNull();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      watch.stop();
      expect(watch.lost, what).toEqual([]);
      expect(await raw(), what).toBe(markedFrom(before));
      if (storedScenario) expect(JSON.stringify(await store.getScenario('g-ghost')), what).toBe(storedScenario);
      await user.click(home);
      expect(onExit, what).toHaveBeenCalledTimes(1);
      // Opened again (there is no way to from Home now), it shows the same screen and is not saved again.
      cleanup();
      render(<SessionView store={store} catalog={catalogWith(fault).catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
      expect(await screen.findByRole('heading', { name: CARDS_UNUSABLE }), what).toBeInTheDocument();
      expect(await raw(), what).toBe(markedFrom(before));
      cleanup();
    }
  });

  test('the second screen never appears for a fetch failure, and the first never for a check failure', async () => {
    for (const [what, fault] of FETCH_CASES) {
      await saveFor('seed');
      render(<SessionView store={store} catalog={catalogWith(fault).catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
      expect(await screen.findByText(CARDS_FAILED), what).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' }), what).toBeInTheDocument();
      expect(screen.queryByText(CARDS_UNUSABLE), what).toBeNull();
      expect(screen.queryByText(CARDS_UNUSABLE_DETAIL), what).toBeNull();
      cleanup();
    }
    for (const [what, fault, which] of CHECK_CASES) {
      await saveFor(which);
      render(<SessionView store={store} catalog={catalogWith(fault).catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
      expect(await screen.findByText(CARDS_UNUSABLE), what).toBeInTheDocument();
      expect(screen.queryByText(CARDS_FAILED), what).toBeNull();
      cleanup();
    }
  });

  test('a Try again whose cards then arrive and fail their checks moves to the second screen, with focus on Back to Home', async () => {
    await saveFor('seed');
    const before = await raw();
    let phase: 'offline' | 'broken' = 'offline';
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { catalog } = catalogWith(
      onWhyNow((b) => {
        if (phase === 'offline') offline();
        return gate.then(() => ({ ...b, name: '' }));
      }),
    );
    const user = userEvent.setup({ delay: null });
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    phase = 'broken';
    await user.click(retry);
    // The retry is out: the first screen stays with the waiting line under it.
    expect(screen.getByText(CARDS_FAILED)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
    release();
    expect(await screen.findByRole('heading', { name: CARDS_UNUSABLE })).toBeInTheDocument();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText(GETTING_READY)).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Back to Home' })).toHaveFocus());
    expect(await raw()).toBe(markedFrom(before));
  });
});

test('a tick carried from an earlier point is not the same tick as one on this point at the same place', () => {
  // The earlier point's second answer and this point's second answer both open with the same 25 characters.
  const carried = { answer: 1, start: 0, end: 25, text: 'Friday is the quarter end', from: 0 };
  const here = { answer: 1, start: 0, end: 25, text: 'Friday is the quarter end' };
  const read = (f: typeof here | typeof carried) => ({ found: [f, null, null], placement: null, reason: null, dropped: 0 });
  expect(sameTicks(read(carried), read(here))).toBe(false);
  expect(sameTicks(read(here), read({ ...here }))).toBe(true);
  expect(sameTicks(read(carried), read({ ...carried }))).toBe(true);
});

test('a pause is offered once when drift shortened the path, and never otherwise', async () => {
  const pauseLines = () => screen.queryAllByText(PAUSE_LINE);
  // Never otherwise: "I'm not sure" with no drift says the nudge, and no pause.
  {
    const { user } = await mount(at('analyse'));
    await user.click(screen.getByRole('button', { name: "I'm not sure" }));
    await waitFor(() => expect(mentorTexts()).toContain(crit(0).nudge));
    expect(pauseLines()).toEqual([]);
    expect((await saved()).pauseOffered).toBeUndefined();
    cleanup();
  }
  // Two earlier turns of rising hedges: "I'm not sure" is the third, so drift says the smaller question, and the pause is offered.
  const quiet = (hedges: number): DeviceRead => ({ ideas: card(0).key_ideas.map(() => false), misconceptions: card(0).misconceptions.map(() => false), hedges, unsure: false });
  const moved = nextPoint(pressHelp(at('analyse'), content, 'show', 4), content, 5);
  const st: SessionState = { ...moved, points: moved.points.map((p, i) => (i === 0 ? { ...p, device: [quiet(0), quiet(1)] } : p)) };
  const { user } = await mount(st);
  expect(pauseLines()).toEqual([]);
  await user.click(screen.getByRole('button', { name: "I'm not sure" }));
  await waitFor(() => expect(mentorTexts()).toContain(crit(1).smaller_steps[0]));
  const [line] = pauseLines();
  expect(pauseLines()).toHaveLength(1);
  expect(line).toHaveAttribute('role', 'status');
  // Not a turn: outside the conversation, and not in the mentor's voice.
  expect(screen.getByRole('log', { name: 'Conversation' })).not.toContainElement(line);
  expect(line).not.toHaveAttribute('data-speaker');
  // Above Done for now.
  expect(line.compareDocumentPosition(screen.getByRole('button', { name: 'Done for now' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await waitFor(async () => expect((await saved()).pauseOffered).toBe(1));
  // Once: another turn does not add a second.
  await user.click(screen.getByRole('button', { name: "I'm not sure" }));
  await waitFor(async () => expect((await saved()).points[1].device).toHaveLength(2));
  expect(pauseLines()).toHaveLength(1);
  // It goes when the learner moves to the next point (R-M2-1)...
  await user.click(screen.getByRole('button', { name: 'Show me' }));
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await waitFor(async () => expect((await saved()).current).toBe(2));
  expect(pauseLines()).toEqual([]);
  cleanup();
  // ...and does not come back when the session is opened again on that later point.
  await mount(await saved());
  expect(screen.getByText('Point 3 of 3')).toBeInTheDocument();
  expect(pauseLines()).toEqual([]);
});

describe('one more question for the colleague, after Frame', () => {
  const LABEL = `Ask ${s.ask.name} one more question`;
  const lateBox = () => screen.queryByRole('textbox', { name: LABEL });
  const margin = () => document.querySelector('aside')!;
  const fromQuestions = () => within(margin()).getByRole('list', { name: 'From your questions' });
  const WHO = s.facts.find((f) => f.id === 'f-who')!.text;

  test('the box is reachable by keyboard and focus returns to the answer box after the reply', async () => {
    expect(lateAskLabel(s.ask.name)).toBe(LABEL);
    const { user } = await mount(at('analyse'), [{ purpose: 'match_fact', reply: { fact: 'f-who' } }]);
    expect(lateBox()).not.toBeNull();
    // By Tab alone from the stage's heading.
    for (let i = 0; i < 40 && document.activeElement !== lateBox(); i++) await user.tab();
    expect(document.activeElement).toBe(lateBox());
    await user.keyboard('Who else needs to know?{Enter}');
    await waitFor(() => expect(within(fromQuestions()).getByText(WHO)).toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(answerBox()));
    // One only: the box goes once it is asked, and the session holds it marked as the later question.
    expect(lateBox()).toBeNull();
    expect((await saved()).asked).toEqual([{ question: 'Who else needs to know?', fact: 'f-who', reply: WHO, late: true }]);
  });

  test('it is disabled while a call is in flight, which the status names as the colleague', async () => {
    const call = held([{ purpose: 'match_fact', reply: { fact: null } }]);
    const { user } = await mount(at('analyse'), [], call.provider);
    await user.type(lateBox()!, 'Is the CEO travelling?');
    await user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    expect(lateBox()).toBeDisabled();
    expect(within(margin()).getByRole('button', { name: 'Ask' })).toBeDisabled();
    expect(screen.getByText('Checking with your colleague…')).toHaveAttribute('role', 'status');
    expect(screen.queryByText('The mentor is reading…')).toBeNull();
    call.release();
    // The colleague's don't-know reply joins the list.
    await waitFor(() => expect(within(fromQuestions()).getByText(NO_FACT_REPLY)).toBeInTheDocument());
  });

  test('in Advise too, and not at Reflect or in an own session', async () => {
    const a = await mount(at('advise', 'guided', 'adv'), [{ purpose: 'match_fact', reply: { fact: 'f-who' } }]);
    await a.user.type(lateBox()!, 'Who else needs to know?');
    await a.user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(within(fromQuestions()).getByText(WHO)).toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Your reply to Dana' })));
    a.view.unmount();
    await mount(at('reflect', 'guided', 'ref'), [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    expect(lateBox()).toBeNull();
    cleanup();
    await store.saveScenario(ownScenario());
    await mount(ownAt('analyse', ownScenario(), 'own-late'));
    expect(screen.queryByRole('textbox', { name: /one more question/ })).toBeNull();
  });

  test.each([
    ['analyse', 'Your answer'],
    ['advise', 'Your reply to Dana'],
  ] as const)("an unusable match in %s is told beside the box in Frame's words, adds nothing, and Try again asks again", async (stage, boxName) => {
    const script: ScriptEntry[] = [
      ...Array.from({ length: 3 }, () => ({ purpose: 'match_fact', reply: { fact: 'f-made-up' } }) as ScriptEntry),
      { purpose: 'match_fact', reply: { fact: 'f-who' } },
    ];
    const { user } = await mount(at(stage), script);
    const stageBox = () => screen.getByRole('textbox', { name: boxName });
    await user.type(stageBox(), 'My words so far.');
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    const alert = await within(margin()).findByRole('alert');
    expect(alert).toHaveTextContent(COULD_NOT_WORK_OUT);
    // Told once, in the margin: the stage's own line, whose Try again would send the stage's text, is not shown.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(lateBox()).toHaveValue('Who else needs to know?');
    expect((await saved()).asked).toEqual([]);
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(within(fromQuestions()).getByText(WHO)).toBeInTheDocument());
    expect(stageBox()).toHaveValue('My words so far.');
    expect((await saved()).asked).toHaveLength(1);
  });

  test('a later question on a fact already found says so and leaves the box', async () => {
    const st = { ...at('analyse'), asked: [{ question: 'Who?', fact: 'f-who', reply: WHO }] };
    const { user } = await mount(st, [{ purpose: 'match_fact', reply: { fact: 'f-who' } }]);
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    await screen.findByText(ALREADY_ASKED);
    expect(lateBox()).not.toBeNull();
    expect((await saved()).asked).toHaveLength(1);
    // Focus stays with the later question: its box, not the stage's answer box.
    await waitFor(() => expect(document.activeElement).toBe(lateBox()));
  });

  test('after a failure, focus goes to the later question’s own Try again in the margin', async () => {
    const script = Array.from({ length: 3 }, () => ({ purpose: 'match_fact', reply: { fact: 'f-made-up' } }) as ScriptEntry);
    const { user } = await mount(at('analyse'), script);
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.keyboard('{Enter}');
    const alert = await within(margin()).findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(within(alert).getByRole('button', { name: 'Try again' })));
  });

  test('asking the later question leaves a stage line that is showing, and its Move on', async () => {
    const { user } = await mount(at('analyse'), [unusable, unusable, unusable, { purpose: 'match_fact', reply: { fact: 'f-who' } }]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(within(fromQuestions()).getByText(WHO)).toBeInTheDocument());
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move on' }));
    expect(await screen.findByText(s.points[1].question)).toBeInTheDocument();
  });

  test('the struggling line goes with the line told last: a later question’s run takes it from the stage’s line', async () => {
    const bad: ScriptEntry = { purpose: 'match_fact', reply: { nonsense: true } };
    const { user } = await mount(at('analyse'), [unusable, unusable, unusable, unusable, unusable, unusable, bad, bad, bad]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    const late = await within(margin()).findByRole('alert');
    await within(late).findByText(COULD_NOT_WORK_OUT);
    // The stage's line stays, without it; the later question's line, told last, carries it, once.
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument();
    expect(screen.getAllByText(STRUGGLING)).toHaveLength(1);
    expect(within(late).getByText(STRUGGLING)).toBeInTheDocument();
    expect(within(late).getByText(RECOMMENDATION_NOTE)).toBeInTheDocument();
  });

  test('a later question’s rate limit leaves the struggling line on the stage’s line, and carries none itself', async () => {
    const { user } = await mount(at('analyse'), [unusable, unusable, unusable, unusable, unusable, unusable, { purpose: 'match_fact', reply: { fail: 'rate_limit' } }]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(STRUGGLING);
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    const late = await within(margin()).findByRole('alert');
    await within(late).findByText('The provider is limiting requests right now. Wait a moment and try again.');
    expect(within(late).queryByText(STRUGGLING)).toBeNull();
    // Still on the stage's line, once.
    expect(screen.getAllByText(STRUGGLING)).toHaveLength(1);
    const stageLine = screen.getAllByRole('alert').find((a) => !margin().contains(a))!;
    expect(within(stageLine).getByText(STRUGGLING)).toBeInTheDocument();
    expect(within(stageLine).getByText(RECOMMENDATION_NOTE)).toBeInTheDocument();
  });

  test('a success at the stage lowers the struggling line the later question’s line carries', async () => {
    const bad: ScriptEntry = { purpose: 'match_fact', reply: { nonsense: true } };
    const { user } = await mount(at('analyse'), [unusable, unusable, unusable, bad, bad, bad, read(HIT, 'Support and finance.'), ack('You found who carries it.')]);
    await send(user, 'Support and finance.');
    await screen.findByText(COULD_NOT);
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.click(within(margin()).getByRole('button', { name: 'Ask' }));
    const late = await within(margin()).findByRole('alert');
    await within(late).findByText(STRUGGLING);
    await user.click(screen.getAllByRole('button', { name: 'Try again' }).find((b) => !margin().contains(b))!);
    expect(await screen.findByText(shown('You found who carries it.', 0))).toBeInTheDocument();
    // The later question's line stays, its own sentence only.
    expect(within(late).getByText(COULD_NOT_WORK_OUT)).toBeInTheDocument();
    expect(screen.queryByText(STRUGGLING)).toBeNull();
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
  });

  test('an unsent later question survives the move from Analyze to Advise', async () => {
    const last = { ...at('advise'), stage: 'analyse' as const, current: s.points.length - 1 };
    const { user } = await mount(last);
    await user.type(lateBox()!, 'Who else needs to know?');
    await user.click(screen.getByRole('button', { name: /Continue|Next/ }));
    await screen.findByRole('textbox', { name: 'Your reply to Dana' });
    expect(lateBox()).toHaveValue('Who else needs to know?');
  });
});
