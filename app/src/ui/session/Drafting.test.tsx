// A written scenario's session opens in Frame as soon as its situation is written, and its questions are written
// while the learner works. Nothing is stored until the whole scenario has passed its checks; then the session is
// stored with the Frame work done so far. Every provider here is scripted. Through the real App.
import 'fake-indexeddb/auto';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { Scenario } from '@/content/schema';
import { assembleScenario, colleagueFor, situationFrom, type SituationDraft, type SituationReply, type WrittenPoint } from '@/engine/generate';
import { pickNext, REASON, type GeneratePlan } from '@/engine/picker';
import { TERMS_VERSION } from '@/engine/sample';
import type { SessionState } from '@/engine/session';
import { RECOMMENDATION_NOTE } from '@/legal/provider-notice';
import type { SetupDeps } from '@/provider/current';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider, Purpose, StructuredRequest } from '@/provider/types';
import { DEV_ATTEMPTS_PREFIX, type AttemptRecord } from '@/store/attempt-record';
import { forgetKeys } from '@/store/keys';
import App from '@/App';
import { LOCAL_MODEL_FACT, REFUSED_IN_DRAFT, REFUSED_IN_FRAME, REFUSED_IN_HOME, SAVE_FAILED, TIMED_OUT, WRITING_SITUATION, writingQuestion } from '@/ui/failures';
import { content, focusWatch, freshStore, store, whole } from './session-test-kit';
import {
  CHANGE_PROVIDER_FROM_DRAFT,
  COULD_NOT_FINISH,
  COULD_NOT_FINISH_DETAIL,
  QUESTIONS_READY,
  SAVE_FAILED_NOTHING_KEPT,
  STILL_WRITING,
  STILL_WRITING_LINE,
  type DraftStart,
} from './Drafting';
import { useSession } from './useSession';

const seen = vi.hoisted(() => ({ drafts: [] as unknown[] }));
// The generator as it is, with the draft it hands over to the waiting screen recorded.
vi.mock('@/engine/generate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/generate')>();
  return {
    ...actual,
    generateScenario: vi.fn((...a: Parameters<typeof actual.generateScenario>) => {
      const [p, plan, c, id, opts = {}] = a;
      const onSituation = opts.onSituation;
      return actual.generateScenario(p, plan, c, id, {
        ...opts,
        onSituation: onSituation && ((d, s) => {
          seen.drafts.push(structuredClone(d));
          onSituation(d, s);
        }),
      });
    }),
  };
});
vi.mock('@/engine/picker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/picker')>();
  return { ...actual, pickNext: vi.fn(actual.pickNext) };
});

const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('../../engine/fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('../../engine/fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const ID = 'g-157';
const SESSION = 'g-157-session';
const PLAN: GeneratePlan = {
  source: 'generate',
  level: 'guided',
  kind: 'routine',
  targets: [
    { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh },
    { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
    { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fits },
  ],
  industry: 'logistics platform',
  dealType: 'API integration partnership',
  topics: ['liability-caps'],
  contrastWith: null,
  lenses: ['stakes', 'assumptions', 'adversary'],
  anchor: 'who-else-is-affected',
};
const situationEntry: ScriptEntry = { purpose: 'generate_scenario', reply };
const pointEntries = (): ScriptEntry[] => points.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r }));
const good = (): ScriptEntry[] => [situationEntry, ...pointEntries()];
const badPoint = (i: number): ScriptEntry => ({ purpose: 'generate_point', reply: { ...structuredClone(points[i]), second: { ...points[i].second, text: 'The learner names who carries it.' } } });
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'qwen3:14b' } as const;
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [{ id: 'claude-x', name: 'Claude X' }] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});
const HOME = 'What would you like to work on?';

/**
 * A scripted provider whose calls of the held purposes wait until released, one at a time or all at once (after
 * `open`, none waits). Every request is recorded.
 */
function gated(script: ScriptEntry[], hold: Purpose[] = ['generate_point'], id: Provider['id'] = 'scripted') {
  const scripted = new ScriptedProvider(script);
  const requests: StructuredRequest<unknown>[] = [];
  const waiting: { purpose: Purpose; go: () => void }[] = [];
  let opened = false;
  const freed = new Set<Purpose>();
  const provider: Provider = {
    id,
    model: scripted.model,
    listModels: () => scripted.listModels(),
    text: (r) => scripted.text(r),
    structured: async <T,>(r: StructuredRequest<T>) => {
      requests.push(r as StructuredRequest<unknown>);
      if (!opened && !freed.has(r.purpose) && hold.includes(r.purpose)) await new Promise<void>((go) => waiting.push({ purpose: r.purpose, go }));
      return scripted.structured(r);
    },
  };
  return {
    provider,
    scripted,
    requests,
    purposes: () => requests.map((r) => r.purpose),
    /** Lets every held call and every later one through. */
    open: () => act(async () => {
      opened = true;
      waiting.splice(0).forEach((w) => w.go());
    }),
    /** Lets every held call of this purpose, and every later one, through; the others stay held. */
    free: (purpose: Purpose) => act(async () => {
      freed.add(purpose);
      for (const w of waiting.filter((x) => x.purpose === purpose)) {
        waiting.splice(waiting.indexOf(w), 1);
        w.go();
      }
    }),
    /** Lets the one held call through, once it is waiting. */
    step: async () => {
      await waitFor(() => expect(waiting.length).toBeGreaterThan(0));
      await act(async () => waiting.shift()!.go());
    },
  };
}

let ids: string[] = [];
beforeEach(async () => {
  await freshStore();
  forgetKeys();
  seen.drafts = [];
  ids = [ID, SESSION];
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
    const next = ids.shift();
    if (next === undefined) throw new Error('an id was drawn that this test did not plan');
    return next as ReturnType<typeof crypto.randomUUID>;
  });
  vi.mocked(pickNext).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const door = () => screen.getByRole('button', { name: 'Give me a scenario' });
const frameHeading = () => screen.getByRole('heading', { name: /Frame/ });
const ownBox = () => screen.getByRole('textbox', { name: 'Your own question' });
const chip = (word: string) => within(screen.getByRole('group', { name: 'Suggested questions' })).getByRole('button', { name: new RegExp(`^${word}`, 'i') });
/** The live line under Frame's heading (an unseen copy of its sentence holds its place). */
const liveLine = () => screen.getByText(STILL_WRITING_LINE, { selector: '[role="status"]' });
const settle = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

/** Nothing written is kept: no scenario, no session. */
async function nothingStored() {
  expect(await store.allScenarios()).toEqual([]);
  expect(await store.unfinishedSessions()).toEqual([]);
  expect(await store.finishedSessions()).toEqual([]);
}

/** The app on Home at guided, its provider the one given; the door writes PLAN. */
async function onHome(p: Provider) {
  await store.saveSettings(firstRunDone);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => p} />);
  await screen.findByRole('button', { name: 'Give me a scenario' });
  vi.mocked(pickNext).mockReturnValueOnce(PLAN);
  return user;
}

/** Home, the door pressed, and the session open in Frame on the draft. */
async function inFrame(p: Provider) {
  const user = await onHome(p);
  await user.click(door());
  await screen.findByRole('heading', { name: /Frame/ });
  return user;
}

describe('Frame opens as soon as the situation is written', () => {
  test('the waiting screen shows until the situation is written', async () => {
    const g = gated(good(), ['generate_scenario']);
    const user = await onHome(g.provider);
    await user.click(door());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(WRITING_SITUATION));
    expect(screen.queryByRole('heading', { name: /Frame/ })).toBeNull();
    await g.step();
    expect(await screen.findByRole('heading', { name: /Frame/ })).toBeInTheDocument();
  });

  test('the session opens in Frame on the situation, with focus where a session puts it, and the line under the heading', async () => {
    const g = gated(good());
    const user = await onHome(g.provider);
    const watch = focusWatch();
    await user.click(door());
    const heading = await screen.findByRole('heading', { name: /Frame/ });
    await waitFor(() => expect(heading).toHaveFocus());
    watch.stop();
    expect(watch.lost).toEqual([]);
    expect(screen.getByText(whole(reply.ask.text))).toBeInTheDocument();
    expect(screen.getByText(whole(reply.brief))).toBeInTheDocument();
    // The quiet line: below the stage's heading, in a status region of its own, outside the conversation.
    const line = liveLine();
    expect(line).toHaveAttribute('role', 'status');
    expect(heading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.closest('[role="log"]')).toBeNull();
    // The situation was written once, and the first question is being written now.
    await waitFor(() => expect(g.purposes()).toEqual(['generate_scenario', 'generate_point']));
    await nothingStored();
  });

  test("while the questions are written, a non-lawyer's Frame already has the plain words and the glossed terms", async () => {
    const g = gated(good());
    const user = await onHome(g.provider);
    await store.saveSettings({ startingPoint: 'not_lawyer' });
    await user.click(door());
    await screen.findByRole('heading', { name: /Frame/ });
    const topic = content.card(PLAN.topics[0]);
    if (topic.kind !== 'topic') throw new Error('the plan names a topic card');
    const block = await screen.findByRole('region', { name: 'In plain words' });
    expect(within(block).getByText(topic.what_it_is)).toBeInTheDocument();
    // The first glossary term on the screen is marked, with the topic card's meaning.
    await waitFor(() => expect(document.querySelectorAll('[data-gloss]').length).toBeGreaterThan(0));
    const first = document.querySelector<HTMLElement>('[data-gloss]')!;
    const entry = topic.glossary.find((e) => e.term.toLowerCase() === first.textContent!.toLowerCase())!;
    expect(first).toHaveAccessibleDescription(entry.meaning);
    // Still a draft: nothing stored, the questions still being written.
    expect(g.purposes()).toEqual(['generate_scenario', 'generate_point']);
    await nothingStored();
  });

  test('the line holds its place when it empties: an unseen copy of its sentence keeps the room it takes, and the live region lies over it', async () => {
    const g = gated(good());
    await inFrame(g.provider);
    const line = liveLine();
    const box = line.parentElement!;
    const reserve = box.querySelector<HTMLElement>('[data-reserve]')!;
    expect(reserve.textContent).toBe(STILL_WRITING_LINE);
    expect(reserve).toHaveAttribute('aria-hidden', 'true');
    expect(reserve.style.visibility).toBe('hidden');
    // The live region is out of the flow, over the copy: its text never takes or gives up room.
    expect(line).toHaveClass('absolute', 'inset-0');
    expect(line.previousElementSibling).toBe(reserve);
    expect(box).toHaveClass('relative');
    await g.open();
    await waitFor(() => expect(line).toBeEmptyDOMElement());
    // Empty, it stays where it was, over the same copy, which still holds the sentence's room.
    expect(line.isConnected).toBe(true);
    expect(line.parentElement).toBe(box);
    expect(reserve.isConnected).toBe(true);
    expect(reserve.textContent).toBe(STILL_WRITING_LINE);
    expect(line).toHaveClass('absolute', 'inset-0');
  });

  test('nothing is stored while the questions are written; once they are, one scenario and one session holding the Frame work', async () => {
    const g = gated([...good(), { purpose: 'match_fact', reply: { fact: 'f-when' } }]);
    const user = await inFrame(g.provider);
    const line = liveLine();
    await user.click(chip('who'));
    await nothingStored();
    await user.type(ownBox(), 'When does this need to be signed?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await screen.findByText(reply.facts.when.text);
    await nothingStored();
    // A question or two written, still nothing.
    await g.step();
    await g.step();
    await nothingStored();
    const focused = document.activeElement;
    const before = document.querySelector('aside')!.textContent;
    await g.open();
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    expect(await store.allScenarios()).toHaveLength(1);
    const [session] = await store.unfinishedSessions<SessionState>();
    expect(session).toMatchObject({ id: SESSION, scenarioId: ID, stage: 'frame', level: 'guided', plan: PLAN.targets });
    expect(session.asked).toEqual([
      { question: reply.facts.who.question, fact: 'f-who', reply: reply.facts.who.text },
      { question: 'When does this need to be signed?', fact: 'f-when', reply: reply.facts.when.text },
    ]);
    expect(session.points).toHaveLength(3);
    // The line empties; nothing else moves and focus is not touched.
    await waitFor(() => expect(line).toBeEmptyDOMElement());
    expect(line.isConnected).toBe(true);
    expect(document.activeElement).toBe(focused);
    expect(frameHeading()).toBeInTheDocument();
    expect(document.querySelector('aside')!.textContent).toBe(before);
    // From here it is an ordinary stored session: the next action is saved.
    await user.click(chip('what'));
    await waitFor(async () => expect((await store.getSession<SessionState>(SESSION))!.asked).toHaveLength(3));
  });

  test('the situation the learner saw is the situation that is stored, field for field', async () => {
    const g = gated(good());
    await inFrame(g.provider);
    expect(seen.drafts).toHaveLength(1);
    const draft = seen.drafts[0] as SituationDraft;
    await g.open();
    await waitFor(async () => expect(await store.allScenarios()).toHaveLength(1));
    const [stored] = await store.allScenarios<Scenario>();
    for (const key of Object.keys(draft) as (keyof SituationDraft)[]) expect(stored[key], key).toEqual(draft[key]);
    expect(Object.keys(stored).filter((k) => k !== 'points' && k !== 'points_planned').sort()).toEqual(Object.keys(draft).sort());
  });

  test('a reload or a second tab while the questions are written finds nothing stored and shows Home as it was', async () => {
    const g = gated(good());
    await inFrame(g.provider);
    const other = render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => g.provider} />);
    const tab = within(other.container);
    expect(await tab.findByRole('heading', { name: HOME })).toBeInTheDocument();
    await tab.findByRole('button', { name: 'Give me a scenario' });
    await settle();
    expect(tab.queryByText(/Pick up where you left off/)).toBeNull();
    await nothingStored();
  });
});

describe('the learner finishes Frame before the questions are ready (state A)', () => {
  test("Analyze cannot be reached on a draft: I'm ready waits, Back to Frame returns as it was, and Go on opens Analyze once ready", async () => {
    const g = gated(good());
    const user = await inFrame(g.provider);
    await user.type(ownBox(), 'half a thought');
    const watch = focusWatch();
    await user.click(screen.getByRole('button', { name: "I'm ready" }));
    const region = screen.getByText(STILL_WRITING).closest('[role="status"]') as HTMLElement;
    expect(region).toHaveFocus();
    await waitFor(() => expect(region).toHaveTextContent(writingQuestion(1, 3)));
    expect(screen.queryByRole('heading', { name: /Analyze/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: /Frame/ })).toBeNull();
    // Back to Frame: as it was, with the half-written question still there.
    await user.click(screen.getByRole('button', { name: 'Back to Frame' }));
    expect(frameHeading()).toBeInTheDocument();
    expect(ownBox()).toHaveValue('half a thought');
    expect(document.activeElement).not.toBe(document.body);
    // By keyboard this time.
    screen.getByRole('button', { name: "I'm ready" }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText(STILL_WRITING)).toBeInTheDocument();
    await g.step();
    expect(region.isConnected).toBe(false);
    const next = screen.getByText(STILL_WRITING).closest('[role="status"]') as HTMLElement;
    await waitFor(() => expect(next).toHaveTextContent(writingQuestion(2, 3)));
    expect(screen.queryByRole('button', { name: 'Go on' })).toBeNull();
    await g.open();
    // Ready: the region says so, and Go on appears and takes focus. Nothing advances by itself.
    const go = await screen.findByRole('button', { name: 'Go on' });
    expect(go).toHaveFocus();
    expect(next).toHaveTextContent(QUESTIONS_READY);
    expect(next).not.toHaveTextContent(STILL_WRITING);
    await settle();
    expect(screen.queryByRole('heading', { name: /Analyze/ })).toBeNull();
    await user.click(go);
    expect(await screen.findByRole('heading', { name: /Analyze/ })).toHaveFocus();
    expect(screen.getByText(points[0].question)).toBeInTheDocument();
    watch.stop();
    expect(watch.lost).toEqual([]);
    await waitFor(async () => expect((await store.getSession<SessionState>(SESSION))!.stage).toBe('analyse'));
  });

  test('a question dropped changes nothing the learner saw; the session runs on the questions that were written', async () => {
    const g = gated([situationEntry, pointEntries()[0], badPoint(1), badPoint(1), badPoint(1), pointEntries()[2]]);
    const user = await inFrame(g.provider);
    const aside = () => document.querySelector('aside')!.textContent;
    const before = aside();
    await g.open();
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    expect(aside()).toBe(before);
    const [session] = await store.unfinishedSessions<SessionState>();
    expect(session.plan).toEqual([PLAN.targets[0], PLAN.targets[2]]);
    expect(session.points).toHaveLength(2);
    // Stored now: I'm ready opens Analyze at once, on the two questions written.
    await user.click(screen.getByRole('button', { name: "I'm ready" }));
    expect(await screen.findByRole('heading', { name: /Point 1 of 2/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(content.habit(PLAN.targets[1].habit).name);
    expect(document.body.textContent).not.toContain(points[1].question);
  });
});

describe('the questions could not be written (state B)', () => {
  test('a refusal replaces the stage; Try the questions again asks again on the same situation and returns to Frame as it was', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated([situationEntry, { purpose: 'generate_point', reply: { fail: 'refused' } }, { purpose: 'generate_point', reply: { fail: 'refused' } }, ...pointEntries()]);
    const user = await onHome(g.provider);
    const watch = focusWatch();
    await user.click(door());
    await screen.findByRole('heading', { name: /Frame/ });
    await user.type(ownBox(), 'kept as typed');
    await g.step();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(COULD_NOT_FINISH);
    expect(alert).toHaveTextContent(REFUSED_IN_DRAFT);
    expect(alert).not.toHaveTextContent(REFUSED_IN_HOME);
    expect(alert).toHaveTextContent(COULD_NOT_FINISH_DETAIL);
    expect(alert.textContent!.indexOf(COULD_NOT_FINISH)).toBeLessThan(alert.textContent!.indexOf(REFUSED_IN_DRAFT));
    expect(screen.queryByRole('heading', { name: /Frame/ })).toBeNull();
    const retry = screen.getByRole('button', { name: 'Try the questions again' });
    expect(retry).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Back to Home' })).toBeInTheDocument();
    await nothingStored();
    // No call the learner did not ask for: nothing more is sent until they press.
    await settle(50);
    expect(g.purposes()).toEqual(['generate_scenario', 'generate_point']);
    // A double press asks once.
    act(() => {
      retry.click();
      retry.click();
    });
    expect(frameHeading()).toBeInTheDocument();
    expect(ownBox()).toHaveValue('kept as typed');
    expect(liveLine()).toBeInTheDocument();
    // It fails again: the same screen.
    await g.step();
    const again = await screen.findByRole('button', { name: 'Try the questions again' });
    expect(again).toHaveFocus();
    expect(g.purposes()).toEqual(['generate_scenario', 'generate_point', 'generate_point']);
    await user.click(again);
    await g.open();
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    // Only questions were asked for again, never the situation.
    expect(g.purposes()).toEqual(['generate_scenario', ...Array(5).fill('generate_point')]);
    expect(ownBox()).toHaveValue('kept as typed');
    watch.stop();
    expect(watch.lost).toEqual([]);
    warn.mockRestore();
  });

  test.each([
    ['too few questions pass the checks', [pointEntries()[0], badPoint(1), badPoint(1), badPoint(1), badPoint(2), badPoint(2), badPoint(2)], null],
    ["the anchor's own question does not pass the checks", [badPoint(0), badPoint(0), badPoint(0), ...pointEntries().slice(1)], null],
    ['a question call times out', [{ purpose: 'generate_point', reply: { fail: 'timeout' } } as ScriptEntry], TIMED_OUT],
  ])('when %s, the screen says so with its own sentence where it has one', async (_n, pointsScript, detail) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated([situationEntry, ...pointsScript], []);
    await inFrame(g.provider);
    const alert = await screen.findByRole('alert');
    // The line of fact follows a time-out only, inside the same alert, and no recommendation note comes with it.
    const fact = detail === TIMED_OUT ? LOCAL_MODEL_FACT : '';
    expect(alert.textContent).toBe(detail === null ? `${COULD_NOT_FINISH}${COULD_NOT_FINISH_DETAIL}` : `${COULD_NOT_FINISH}${detail}${fact}${COULD_NOT_FINISH_DETAIL}`);
    if (detail === TIMED_OUT) expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
    // The way back is the same for every reason: the questions are asked for again on the same situation.
    expect(screen.getByRole('button', { name: 'Try the questions again' })).toHaveFocus();
    await nothingStored();
    warn.mockRestore();
  });

  test('a failed colleague reply is reported in Frame and does not stop the writing; a failed question call is not a Frame error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated([...good(), { purpose: 'match_fact', reply: { fail: 'refused' } }]);
    const user = await inFrame(g.provider);
    await user.type(ownBox(), 'Who else signs off?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_IN_FRAME);
    expect(screen.queryByText(COULD_NOT_FINISH)).toBeNull();
    expect(frameHeading()).toBeInTheDocument();
    await g.open();
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    expect(screen.queryByText(COULD_NOT_FINISH)).toBeNull();
    cleanup();
    await freshStore();
    ids = [ID, SESSION];

    // The writer fails while a colleague reply is out: the failure is the writer's, and Frame shows no error of it.
    const h = gated(
      [situationEntry, { purpose: 'generate_point', reply: { fail: 'refused' } }, ...pointEntries(), { purpose: 'match_fact', reply: { fact: 'f-who' } }],
      ['generate_point', 'match_fact'],
    );
    const user2 = await inFrame(h.provider);
    await user2.type(ownBox(), 'Who is the buyer?');
    await user2.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(h.purposes()).toContain('match_fact'));
    await h.open();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(COULD_NOT_FINISH);
    await user2.click(screen.getByRole('button', { name: 'Try the questions again' }));
    expect(frameHeading()).toBeInTheDocument();
    expect(screen.queryByText(REFUSED_IN_DRAFT)).toBeNull();
    expect(screen.queryByText(REFUSED_IN_FRAME)).toBeNull();
    // The colleague's reply arrived as usual.
    expect(screen.getByText(reply.facts.who.text)).toBeInTheDocument();
    warn.mockRestore();
  });
});

describe('leaving before the questions are ready', () => {
  test('Done for now aborts the writing, stores nothing, and Home takes focus with its door enabled', async () => {
    const g = gated(good());
    const user = await inFrame(g.provider);
    await user.click(chip('who'));
    await waitFor(() => expect(g.purposes()).toContain('generate_point'));
    const watch = focusWatch();
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    expect(await screen.findByRole('heading', { name: HOME })).toHaveFocus();
    watch.stop();
    expect(watch.lost).toEqual([]);
    const pointCall = g.requests.find((r) => r.purpose === 'generate_point')!;
    expect(pointCall.signal?.aborted).toBe(true);
    await g.open();
    await settle();
    await nothingStored();
    expect(door()).toBeEnabled();
  });

  test('Back to Home after a failure stores nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated([situationEntry, { purpose: 'generate_point', reply: { fail: 'refused' } }], []);
    const user = await inFrame(g.provider);
    await screen.findByRole('alert');
    const watch = focusWatch();
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    expect(await screen.findByRole('heading', { name: HOME })).toHaveFocus();
    watch.stop();
    expect(watch.lost).toEqual([]);
    await nothingStored();
    warn.mockRestore();
  });

  test('once the save has begun, leaving keeps the work: the session is found on Home', async () => {
    const g = gated(good());
    let go!: () => void;
    const gate = new Promise<void>((r) => (go = r));
    const save = store.saveScenario.bind(store);
    vi.spyOn(store, 'saveScenario').mockImplementation(async (x) => {
      await gate;
      return save(x);
    });
    const user = await inFrame(g.provider);
    await user.click(chip('who'));
    await g.open();
    await waitFor(() => expect(store.saveScenario).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    expect(await screen.findByRole('heading', { name: HOME })).toBeInTheDocument();
    await act(async () => go());
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    const [kept] = await store.unfinishedSessions<SessionState>();
    expect(kept).toMatchObject({ id: SESSION, scenarioId: ID, stage: 'frame' });
    expect(kept.asked).toHaveLength(1);
    // The Home the learner is on offers it, with no reload.
    expect(await screen.findByText(/Pick up where you left off/)).toBeInTheDocument();
  });
});

describe('the calls that wrote the scenario', () => {
  test('are on the stored session: the situation from the waiting screen (its re-ask included) and the questions from the session', async () => {
    // The first situation reply cannot be used and is asked for again: both calls are counted.
    const g = gated([{ purpose: 'generate_scenario', reply: { nonsense: true } }, ...good()], []);
    await inFrame(g.provider);
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    const [kept] = await store.unfinishedSessions<SessionState>();
    const made = g.purposes().reduce<Partial<Record<Purpose, number>>>((c, x) => ({ ...c, [x]: (c[x] ?? 0) + 1 }), {});
    expect(made).toEqual({ generate_scenario: 2, generate_point: 3 });
    expect(kept.calls).toEqual(made);
  });
});

describe('the session hook on a draft', () => {
  test('no state beyond Frame is taken on a draft, whatever is committed, and nothing is saved', async () => {
    const situation = situationFrom(reply, colleagueFor(ID), PLAN.dealType).situation;
    const { points: _none, ...draft } = assembleScenario(situation, [], PLAN, ID, 'scripted');
    const start: DraftStart = { plan: PLAN, content, scenarioId: ID, draft, situation };
    const p = new ScriptedProvider([{ purpose: 'generate_point', reply: { hang: true } }]);
    const { result, unmount } = renderHook(() => useSession(store, catalogOf(content), p, SESSION, start));
    expect(result.current.state).toMatchObject({ stage: 'frame', scenarioId: ID, points: [] });
    expect(result.current.draft).toEqual(draft);
    act(() => result.current.commit({ ...result.current.state!, stage: 'analyse' }));
    expect(result.current.state!.stage).toBe('frame');
    act(() => result.current.commit({ ...result.current.state!, asked: [{ question: 'q?', fact: null, reply: 'r' }] }));
    expect(result.current.state!.asked).toHaveLength(1);
    await settle();
    await nothingStored();
    unmount();
  });
});

describe('what is done while the questions are adopted and saved is kept', () => {
  test("a colleague reply that was out when the scenario was adopted is stored with every point and the plan", async () => {
    const g = gated([...good(), { purpose: 'match_fact', reply: { fact: 'f-when' } }], ['generate_point', 'match_fact']);
    const user = await inFrame(g.provider);
    await user.type(ownBox(), 'When does this need to be signed?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(g.purposes()).toContain('match_fact'));
    // The questions arrive and the scenario is adopted and stored while the reply is still out.
    await g.free('generate_point');
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    expect((await store.getSession<SessionState>(SESSION))!.asked).toEqual([]);
    await g.free('match_fact');
    await screen.findByText(reply.facts.when.text);
    await waitFor(async () => expect((await store.getSession<SessionState>(SESSION))!.asked).toHaveLength(1));
    const session = (await store.getSession<SessionState>(SESSION))!;
    expect(session.asked[0]).toEqual({ question: 'When does this need to be signed?', fact: 'f-when', reply: reply.facts.when.text });
    expect(session.points).toHaveLength(3);
    expect(session.plan).toEqual(PLAN.targets);
  });

  test('a chip pressed while the scenario is being saved is in the stored session, with no further action', async () => {
    const g = gated(good());
    let go!: () => void;
    const gate = new Promise<void>((r) => (go = r));
    const save = store.saveScenario.bind(store);
    vi.spyOn(store, 'saveScenario').mockImplementation(async (x) => {
      await gate;
      return save(x);
    });
    const user = await inFrame(g.provider);
    await g.open();
    await waitFor(() => expect(store.saveScenario).toHaveBeenCalledTimes(1));
    await user.click(chip('who'));
    await act(async () => go());
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    const [session] = await store.unfinishedSessions<SessionState>();
    expect(session.asked).toEqual([{ question: reply.facts.who.question, fact: 'f-who', reply: reply.facts.who.text }]);
  });
});

describe('a save that fails says only what is true', () => {
  test('nothing saved: its own screen, Try again saves again with no call, and leaving is said to keep nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated(good(), []);
    const save = store.saveScenario.bind(store);
    vi.spyOn(store, 'saveScenario').mockRejectedValueOnce(new Error('store full')).mockImplementation((x) => save(x));
    const user = await onHome(g.provider);
    const watch = focusWatch();
    await user.click(door());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(`${SAVE_FAILED}${SAVE_FAILED_NOTHING_KEPT}`);
    expect(alert).not.toHaveTextContent(/question/i);
    const again = screen.getByRole('button', { name: 'Try again' });
    expect(again).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Try the questions again' })).toBeNull();
    await nothingStored();
    const calls = g.requests.length;
    await user.click(again);
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    expect(g.requests).toHaveLength(calls);
    expect(frameHeading()).toBeInTheDocument();
    watch.stop();
    expect(watch.lost).toEqual([]);
    warn.mockRestore();
  });

  test('the scenario saved and the session not: leaving is said to keep nothing, and Back to Home removes the saved scenario (ruling T26-d)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated(good(), []);
    const save = store.saveSession.bind(store);
    vi.spyOn(store, 'saveSession').mockRejectedValueOnce(new Error('store full')).mockImplementation((x) => save(x));
    const user = await inFrame(g.provider);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(`${SAVE_FAILED}${SAVE_FAILED_NOTHING_KEPT}`);
    expect(await store.allScenarios()).toHaveLength(1);
    expect(await store.unfinishedSessions()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    await waitFor(async () => expect(await store.allScenarios()).toEqual([]));
    expect(await store.unfinishedSessions()).toEqual([]);
    warn.mockRestore();
  });

  test('if removing the saved scenario fails, it is said in the console and nothing else changes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated(good(), []);
    const save = store.saveSession.bind(store);
    vi.spyOn(store, 'saveSession').mockRejectedValueOnce(new Error('store full')).mockImplementation((x) => save(x));
    vi.spyOn(store, 'deleteScenario').mockRejectedValueOnce(new Error('locked'));
    const user = await inFrame(g.provider);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    await waitFor(() => expect(warn).toHaveBeenCalledWith('Could not remove the scenario saved without its session.', expect.any(Error)));
    expect(await store.allScenarios()).toHaveLength(1);
    warn.mockRestore();
  });
});

describe('Settings from a written session', () => {
  test('while the questions are written Settings is shown and cannot be pressed; once the save has begun it opens', async () => {
    const g = gated(good());
    const user = await inFrame(g.provider);
    const settings = within(screen.getByRole('banner')).getByRole('button', { name: 'Settings' });
    expect(settings).toBeDisabled();
    await user.click(settings);
    expect(frameHeading()).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull();
    await g.open();
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    await waitFor(() => expect(settings).toBeEnabled());
    await user.click(settings);
    expect(await screen.findByRole('heading', { name: 'Settings' })).toHaveFocus();
  });
});

describe('Change provider from a written session', () => {
  async function toSetupAndSave(user: ReturnType<typeof userEvent.setup>) {
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Change provider' }));
    if (screen.queryByText(CHANGE_PROVIDER_FROM_DRAFT)) await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Change provider' }));
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Ollama' }));
    await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
    await user.click(screen.getByRole('button', { name: 'Test and save' }));
  }

  const banner = () => within(screen.getByRole('banner'));
  /**
   * Change provider on a draft is a two-step control (ruling F-1): the first press says what leaving costs, with focus on
   * Stay here; Stay here and Escape each return focus to the control and change nothing. Checks both, on whatever
   * screen the draft is showing, and leaves the line shown again.
   */
  async function stayThenAsk(user: ReturnType<typeof userEvent.setup>, onScreen: () => HTMLElement) {
    const before = onScreen();
    for (const way of ['button', 'escape'] as const) {
      await user.click(banner().getByRole('button', { name: 'Change provider' }));
      expect(screen.getByText(CHANGE_PROVIDER_FROM_DRAFT)).toBeInTheDocument();
      const stay = banner().getByRole('button', { name: 'Stay here' });
      expect(stay).toHaveFocus();
      // A screen reader hears why, on either control of the second step (R4).
      expect(stay).toHaveAccessibleDescription(CHANGE_PROVIDER_FROM_DRAFT);
      expect(banner().getByRole('button', { name: 'Change provider' })).toHaveAccessibleDescription(CHANGE_PROVIDER_FROM_DRAFT);
      expect(screen.queryByRole('heading', { name: 'Choose what powers the mentor' })).toBeNull();
      if (way === 'button') await user.click(stay);
      else await user.keyboard('{Escape}');
      expect(screen.queryByText(CHANGE_PROVIDER_FROM_DRAFT)).toBeNull();
      expect(banner().getByRole('button', { name: 'Change provider' })).toHaveFocus();
      expect(onScreen()).toBe(before);
    }
    await user.click(banner().getByRole('button', { name: 'Change provider' }));
    expect(banner().getAllByRole('button', { name: 'Change provider' })).toHaveLength(1);
  }

  test('while the questions are written it leaves the draft only at the second press: nothing is kept, and setup comes back to the same plan', async () => {
    ids = [ID, SESSION, 'g-157-second'];
    const g = gated([...good(), { purpose: 'generate_scenario', reply: { hang: true } }]);
    const user = await inFrame(g.provider);
    const watch = focusWatch();
    await user.click(chip('who'));
    await user.type(ownBox(), 'kept while I stay');
    await stayThenAsk(user, frameHeading);
    expect(ownBox()).toHaveValue('kept while I stay');
    expect(g.purposes()).toEqual(['generate_scenario', 'generate_point']);
    watch.stop();
    expect(watch.lost).toEqual([]);
    await toSetupAndSave(user);
    expect(await screen.findByText('Writing a scenario for you…')).toBeInTheDocument();
    await waitFor(() => expect(g.purposes().filter((x) => x === 'generate_scenario')).toHaveLength(2));
    await nothingStored();
  });

  test('from state B: Stay here keeps the failure screen; the second press leaves, and Cancel in setup goes Home with nothing kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated([situationEntry, { purpose: 'generate_point', reply: { fail: 'refused' } }]);
    const user = await inFrame(g.provider);
    await user.type(ownBox(), 'my notes');
    await g.step();
    expect(await screen.findByRole('alert')).toHaveTextContent(COULD_NOT_FINISH);
    const watch = focusWatch();
    await stayThenAsk(user, () => screen.getByRole('button', { name: 'Try the questions again' }));
    expect(screen.getByRole('alert')).toHaveTextContent(COULD_NOT_FINISH);
    watch.stop();
    expect(watch.lost).toEqual([]);
    await user.click(banner().getByRole('button', { name: 'Change provider' }));
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: HOME })).toBeInTheDocument();
    await nothingStored();
    warn.mockRestore();
  });

  test('from the unsaved screen: Stay here keeps it; the second press leaves and nothing is kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated(good(), []);
    vi.spyOn(store, 'saveScenario').mockRejectedValue(new Error('store full'));
    const user = await onHome(g.provider);
    await user.click(door());
    expect(await screen.findByRole('alert')).toHaveTextContent(SAVE_FAILED);
    const watch = focusWatch();
    await stayThenAsk(user, () => screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toHaveTextContent(SAVE_FAILED);
    watch.stop();
    expect(watch.lost).toEqual([]);
    await user.click(banner().getByRole('button', { name: 'Change provider' }));
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: HOME })).toBeInTheDocument();
    await nothingStored();
    warn.mockRestore();
  });

  test('once the save has begun it is an ordinary session: setup comes back to it, with what was done, and no second scenario is written', async () => {
    const g = gated(good());
    let go!: () => void;
    const gate = new Promise<void>((r) => (go = r));
    const save = store.saveScenario.bind(store);
    vi.spyOn(store, 'saveScenario').mockImplementation(async (x) => {
      await gate;
      return save(x);
    });
    const user = await inFrame(g.provider);
    await user.click(chip('who'));
    await g.open();
    await waitFor(() => expect(store.saveScenario).toHaveBeenCalledTimes(1));
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Change provider' }));
    // From a session whose save has begun, one press leaves: nothing is said first.
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    expect(screen.queryByText(CHANGE_PROVIDER_FROM_DRAFT)).toBeNull();
    await act(async () => go());
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    await user.click(screen.getByRole('radio', { name: 'Ollama' }));
    await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
    await user.click(screen.getByRole('button', { name: 'Test and save' }));
    expect(await screen.findByRole('heading', { name: /Frame/ })).toBeInTheDocument();
    expect(screen.getByText(reply.facts.who.text)).toBeInTheDocument();
    expect(screen.queryByText(STILL_WRITING_LINE)).toBeNull();
    expect(g.purposes().filter((x) => x === 'generate_scenario')).toHaveLength(1);
    expect(await store.allScenarios()).toHaveLength(1);
    expect(screen.queryByText('Writing a scenario for you…')).toBeNull();
  });
});

describe('Try the questions again, twice', () => {
  test('a second call while the first retry is writing makes no second run', async () => {
    const situation = situationFrom(reply, colleagueFor(ID), PLAN.dealType).situation;
    const { points: _none, ...draft } = assembleScenario(situation, [], PLAN, ID, 'scripted');
    const start: DraftStart = { plan: PLAN, content, scenarioId: ID, draft, situation };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated([{ purpose: 'generate_point', reply: { fail: 'refused' } }, ...pointEntries()], []);
    const { result, unmount } = renderHook(() => useSession(store, catalogOf(content), g.provider, SESSION, start));
    await waitFor(() => expect(result.current.drafting).toMatchObject({ phase: 'failed' }));
    expect(g.purposes()).toEqual(['generate_point']);
    // The next run's first call waits, so the first retry is still writing when the second call comes.
    let hold!: () => void;
    const gate = new Promise<void>((r) => (hold = r));
    const structured = g.provider.structured.bind(g.provider);
    vi.spyOn(g.provider, 'structured').mockImplementation(async (r) => {
      await gate;
      return structured(r);
    });
    act(() => result.current.retryQuestions());
    expect(result.current.drafting).toMatchObject({ phase: 'writing' });
    act(() => result.current.retryQuestions());
    await settle();
    expect(vi.mocked(g.provider.structured)).toHaveBeenCalledTimes(1);
    await act(async () => hold());
    await waitFor(() => expect(result.current.drafting).toBeNull());
    expect(g.purposes()).toEqual(['generate_point', 'generate_point', 'generate_point', 'generate_point']);
    unmount();
    warn.mockRestore();
  });
});

describe('the development record of the questions', () => {
  const start = (): DraftStart => {
    const situation = situationFrom(reply, colleagueFor(ID), PLAN.dealType).situation;
    const { points: _none, ...draft } = assembleScenario(situation, [], PLAN, ID, 'scripted');
    return { plan: PLAN, content, scenarioId: ID, draft, situation };
  };
  const records = async (n: number) => {
    await waitFor(async () => expect(await store.devRecords(DEV_ATTEMPTS_PREFIX)).toHaveLength(n));
    return (await store.devRecords(DEV_ATTEMPTS_PREFIX)).map((r) => r.value as AttemptRecord);
  };

  test('Try the questions again makes a second record for the same scenario and keeps the first', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const g = gated([{ purpose: 'generate_point', reply: { fail: 'refused' } }, ...pointEntries()], []);
    const { result, unmount } = renderHook(() => useSession(store, catalogOf(content), g.provider, SESSION, start()));
    await waitFor(() => expect(result.current.drafting).toMatchObject({ phase: 'failed' }));
    const [first] = await records(1);
    expect(first.outcome).toMatchObject({ kind: 'not_kept', reason: 'refused' });
    act(() => result.current.retryQuestions());
    await waitFor(() => expect(result.current.drafting).toBeNull());
    const both = await records(2);
    const kept = both.find((r) => r.outcome.kind === 'kept')!;
    expect(both.filter((r) => r.scenarioId === ID)).toHaveLength(2);
    expect(both).toContainEqual(first);
    expect(kept.attempts.filter((a) => a.step === 'point').map((a) => a.n)).toEqual([1, 2, 3]);
    expect(kept.attempts.every((a) => a.step === 'point')).toBe(true);
    unmount();
    warn.mockRestore();
  });

  test('a record that cannot be written leaves the questions written and saved', async () => {
    vi.spyOn(store, 'putDevRecord').mockRejectedValue(new Error('quota'));
    const g = gated(pointEntries(), []);
    const { result, unmount } = renderHook(() => useSession(store, catalogOf(content), g.provider, SESSION, start()));
    await waitFor(() => expect(result.current.drafting).toBeNull());
    expect(await store.allScenarios()).toHaveLength(1);
    expect(store.putDevRecord).toHaveBeenCalledTimes(1);
    unmount();
  });
});
