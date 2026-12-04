// Frame in a session on the learner's own scenario: no colleague, no call; the learner's questions are kept with what
// they know or marked to find out; the level's cap holds; the question-word chips. Through the real session screen.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import type { Level, Scenario } from '@/content/schema';
import { toReflect } from '@/engine/advise';
import { nextPoint, openPoint, pressHelp } from '@/engine/analyse';
import { vocabularyOf } from '@/engine/own/identify';
import { assembleOwn, OWN_LINE, type OwnPlan } from '@/engine/own/plan';
import type { Reading } from '@/engine/own/read';
import { FRAME_CAP, startSession, toAnalyse, type SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';
import { COULD_NOT_FINISH, QUESTIONS_READY, STILL_WRITING, STILL_WRITING_LINE } from '@/ui/session/Drafting';
import { content, focusWatch, freshStore, mount, NARRATIVE, saved, store } from '@/ui/session/session-test-kit';
import { act, renderHook } from '@testing-library/react';
import { catalogOf } from '@/content/catalog';
import { useSession } from '@/ui/session/useSession';
import { FIND_OUT, ownFrameLine, SAVE_KNOWN, TO_FIND_OUT, WHAT_YOU_KNOW } from './OwnFrame';
import { asConfirmed } from '@/engine/own/own-test-kit';

const V = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const TEXT = asConfirmed(
  'Our customer wants to end the services agreement early because the vendor missed two delivery dates. ' +
    'The sales lead asks whether we can let them out without a fee before the quarter closes.',
);
const READ: Reading = {
  thin: false,
  title: 'A customer wants out early',
  restated: 'A customer wants to end its services agreement early after missed delivery dates. The sales lead asks about letting them out without a fee.',
  stated: ['The vendor missed two delivery dates.'],
  counsel: [{ word: 'what', question: 'What does the agreement say about ending early?', why: 'It sets what a fee-free exit gives up.' }],
  audience: 'business colleague',
  sizing: { stakes: 2, complexity: 2, reversibility: 2, time: 2 },
  hypothetical: 'The customer has already found a new vendor.',
  cards: [{ id: 'who-else-is-affected', why: 'Others live with an early exit.' }],
  topic: null,
};
const PLAN: OwnPlan = {
  p1: { question: 'Who will deal with the fallout once this customer is let out early?', label: 'Named those who live with the exit' },
  p2: { question: 'What is the quarter close tied to for the sales lead?', label: 'Asked what the deadline depends on' },
  p3: { question: 'What would have to be true to let the customer out without a fee?', label: 'Offered a conditional exit' },
};
const TARGETS = [
  { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: 'r' },
  { habit: 'why-now', criterion: 'what-date-is-for', reason: 'r' },
  { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: 'r' },
];
const own = (level: Level = 'guided'): Scenario =>
  assembleOwn({ text: TEXT, read: READ, targets: TARGETS, plan: PLAN, id: `own-${level}`, level, model: 'scripted', content });

/** A provider any call to which fails the test. */
const refusing = (): Provider => {
  const no = () => {
    throw new Error('no call may be made');
  };
  return { id: 'scripted', model: 'scripted', listModels: no, structured: no, text: no } as unknown as Provider;
};

/** An own session saved at the start of a stage, built with the engine. */
function ownAt(stage: 'frame' | 'analyse' | 'advise' | 'reflect', level: Level = 'guided'): SessionState {
  const s = own(level);
  let st = startSession(s, level, 1, 'sess', TARGETS);
  if (stage === 'frame') return st;
  st = openPoint(toAnalyse(st, 2), content.withScenarios([s]), 3);
  if (stage === 'analyse') return st;
  for (let i = 0; i < s.points.length; i++) st = nextPoint(pressHelp(st, content.withScenarios([s]), 'show', 4), content.withScenarios([s]), 5);
  if (stage === 'advise') return st;
  return toReflect({ ...st, draft: 'A short reply.', notes: ['A note on the draft.'] }, 6);
}

async function mountOwn(stage: 'frame' | 'analyse' | 'advise' | 'reflect', level: Level = 'guided', provider: Provider = refusing()) {
  await store.saveScenario(own(level));
  return mount(ownAt(stage, level), [], provider);
}

const box = () => screen.getByRole('textbox', { name: 'Your question' });
const knownBox = () => screen.getByRole('textbox', { name: WHAT_YOU_KNOW });

beforeEach(async () => {
  await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

test('Frame shows the restated situation where a seed shows its ask, the mentor\'s line with the cap, and the line saying a model wrote it', async () => {
  await mountOwn('frame', 'supported');
  expect(screen.getByText(READ.restated)).toBeInTheDocument();
  expect(screen.getByText(ownFrameLine(FRAME_CAP.supported))).toBeInTheDocument();
  expect(screen.getByText('Before you advise, what would you want to find out? Write up to 4 questions.')).toBeInTheDocument();
  expect(screen.getByText(OWN_LINE)).toBeInTheDocument();
});

test('in Frame a question is saved with what the learner knows, or marked to find out, and no call is made', async () => {
  const { user } = await mountOwn('frame');
  const save = screen.getByRole('button', { name: SAVE_KNOWN });
  const findOut = screen.getByRole('button', { name: FIND_OUT });
  expect(save).toBeDisabled();
  expect(findOut).toBeDisabled();
  await user.type(box(), 'Who signed the order form?');
  expect(findOut).toBeEnabled();
  expect(save).toBeDisabled();
  await user.type(knownBox(), 'The sales lead did.');
  const watch = focusWatch();
  await user.click(save);
  await waitFor(async () => expect((await saved()).asked).toHaveLength(1));
  expect(box()).toHaveValue('');
  expect(knownBox()).toHaveValue('');
  await user.type(box(), 'When does the quarter close?');
  await user.click(screen.getByRole('button', { name: FIND_OUT }));
  await waitFor(async () => expect((await saved()).asked).toHaveLength(2));
  watch.stop();
  expect(watch.lost).toEqual([]);
  expect((await saved()).asked).toEqual([
    { question: 'Who signed the order form?', fact: null, reply: 'The sales lead did.' },
    { question: 'When does the quarter close?', fact: null, reply: '', findOut: true },
  ]);
  const log = screen.getByRole('log', { name: 'Your questions' });
  expect(within(log).getByText('The sales lead did.', { exact: false })).toBeInTheDocument();
  expect(within(log).getByText(TO_FIND_OUT)).toBeInTheDocument();
  expect(screen.getByText('1 question left')).toBeInTheDocument();
});

test.each(['guided', 'supported', 'independent'] as const)('the Frame cap for the level holds at %s', async (level) => {
  const { user } = await mountOwn('frame', level);
  for (let i = 0; i < FRAME_CAP[level]; i++) {
    await user.type(box(), `Question ${i + 1}?`);
    await user.click(screen.getByRole('button', { name: FIND_OUT }));
  }
  await waitFor(async () => expect((await saved()).asked).toHaveLength(FRAME_CAP[level]));
  expect(screen.getByText('0 questions left')).toBeInTheDocument();
  expect(box()).toBeDisabled();
  expect(knownBox()).toBeDisabled();
  expect(screen.getByRole('button', { name: FIND_OUT })).toBeDisabled();
  expect(screen.getByRole('button', { name: SAVE_KNOWN })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole('button', { name: "I'm ready" })).toHaveFocus());
});

test('the question-word chips show at Guided and Supported and not at Independent', async () => {
  for (const level of ['guided', 'supported', 'independent'] as const) {
    const { view } = await mountOwn('frame', level);
    const group = screen.queryByRole('group', { name: 'Question words' });
    if (level === 'independent') expect(group).toBeNull();
    else expect(within(group!).getAllByRole('button').map((b) => b.textContent)).toEqual(['Who', 'What', 'When', 'Where', 'Why', 'How']);
    view.unmount();
  }
});

test('a chip puts its word at the start of the box with the caret after it, and a second chip replaces the first word', async () => {
  const { user } = await mountOwn('frame', 'supported');
  await user.click(screen.getByRole('button', { name: 'Who' }));
  expect(box()).toHaveValue('Who ');
  expect(box()).toHaveFocus();
  expect((box() as HTMLInputElement).selectionStart).toBe(4);
  await user.keyboard('pays if it slips?');
  expect(box()).toHaveValue('Who pays if it slips?');
  await user.click(screen.getByRole('button', { name: 'Why' }));
  expect(box()).toHaveValue('Why pays if it slips?');
  expect(box()).toHaveFocus();
  expect((box() as HTMLInputElement).selectionStart).toBe(4);
  await user.click(screen.getByRole('button', { name: 'Where' }));
  expect(box()).toHaveValue('Where pays if it slips?');
  expect((box() as HTMLInputElement).selectionStart).toBe(6);
  // A box that does not start with a question word gets the word in front.
  await user.clear(box());
  await user.type(box(), 'is the date fixed?');
  await user.click(screen.getByRole('button', { name: 'How' }));
  expect(box()).toHaveValue('How is the date fixed?');
});

test('no simulated colleague appears in an own session', async () => {
  for (const stage of ['frame', 'analyse', 'advise', 'reflect'] as const) {
    const script = stage === 'reflect' ? [{ purpose: 'reflect_narrative' as const, reply: NARRATIVE }] : [];
    await store.saveScenario(own());
    const { view } = await mount(ownAt(stage), script);
    expect(document.querySelector('[data-speaker="colleague"]'), stage).toBeNull();
    expect(document.body.textContent, stage).not.toContain('(simulated)');
    // The only colleague named is one the learner may write to in Advise (Global Constraints copy).
    expect(document.body.textContent!.replace('A business colleague', ''), stage).not.toContain('colleague');
    view.unmount();
  }
});

test('an own session never shows the drafting line or either drafting state', async () => {
  const { user } = await mountOwn('frame');
  const drafting = [STILL_WRITING_LINE, STILL_WRITING, QUESTIONS_READY, COULD_NOT_FINISH];
  for (const line of drafting) expect(screen.queryByText(line)).toBeNull();
  expect(document.querySelector('[data-reserve]')).toBeNull();
  await user.click(screen.getByRole('button', { name: "I'm ready" }));
  expect(await screen.findByRole('heading', { name: /Analyze/ })).toBeInTheDocument();
  for (const line of drafting) expect(screen.queryByText(line)).toBeNull();
  expect(document.querySelector('[data-reserve]')).toBeNull();
});

describe('the hold at the end of Frame is gone', () => {
  test("I'm ready goes on to Analyze, with the first point's question, and the session is saved there", async () => {
    const { user } = await mountOwn('frame');
    await user.type(box(), 'Who signed?');
    await user.click(screen.getByRole('button', { name: FIND_OUT }));
    await user.click(screen.getByRole('button', { name: "I'm ready" }));
    expect(await screen.findByRole('heading', { name: /Analyze/ })).toBeInTheDocument();
    expect(screen.getByText(own().points[0].question)).toBeInTheDocument();
    expect(screen.queryByText(/not available in this build/)).toBeNull();
    await waitFor(async () => expect((await saved()).stage).toBe('analyse'));
    expect((await saved()).asked).toHaveLength(1);
  });

  test('while the next session loads in the same hook, nothing of the own session before it is kept: no vocabulary, and none loaded', async () => {
    await store.saveScenario(own());
    await store.saveSession(ownAt('frame'));
    await store.saveSession(startSession(content.scenario('friday-signature'), 'guided', 1, 'seed-sess'));
    const catalog = catalogOf(content);
    const provider = refusing();
    const loader = vi.fn(async () => V);
    const { result, rerender } = renderHook(({ id }) => useSession(store, catalog, provider, id, undefined, {}, loader), { initialProps: { id: 'sess' } });
    await waitFor(() => expect(result.current.vocabulary).toBe(V));
    expect(loader).toHaveBeenCalledTimes(1);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const get = store.getSession.bind(store);
    vi.spyOn(store, 'getSession').mockImplementation(async (id) => {
      await gate;
      return get(id);
    });
    rerender({ id: 'seed-sess' });
    // While it loads: the state's vocabulary is gone, the kept one is not handed out, and none is loaded for it.
    expect(result.current.vocabulary).toBeNull();
    let got: unknown = 'unset';
    await act(async () => {
      got = await result.current.ensureVocabulary();
    });
    expect(got).toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);
    await act(async () => release());
    await waitFor(() => expect(result.current.state?.id).toBe('seed-sess'));
    expect(result.current.vocabulary).toBeNull();
  });

  test('a session stored at Frame under the hold resumes in Frame and goes on normally', async () => {
    await store.saveScenario(own());
    const { user } = await mount({ ...ownAt('frame'), asked: [{ question: 'Who signed?', fact: null, reply: '', findOut: true }] }, [], refusing());
    expect(screen.getByRole('heading', { name: 'Frame: decide what to ask' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "I'm ready" }));
    expect(await screen.findByRole('heading', { name: /Analyze/ })).toBeInTheDocument();
  });
});

test.each([
  ["What's the deadline?", 'Who the deadline?'],
  ['What’s the deadline?', 'Who the deadline?'],
  ["Who's paying?", 'Who paying?'],
  ["Where's the order form?", 'Who the order form?'],
  ["How's it priced?", 'Who it priced?'],
  ["When's it due?", 'Who it due?'],
  ['Why’s it late?', 'Who it late?'],
])('a leading question word with a clitic is replaced whole by the chip: %s', async (typed, after) => {
  const { user } = await mountOwn('frame', 'supported');
  await user.type(box(), typed);
  await user.click(screen.getByRole('button', { name: 'Who' }));
  expect(box()).toHaveValue(after);
});
