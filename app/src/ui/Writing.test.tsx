import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// Home's door to a written scenario and the waiting screen: the plan the picker makes when the door is pressed,
// the whole scenario written on one screen, checked, saved and opened as a session; or, on any failure or on
// Cancel, nothing stored and no session started. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildCatalog, CardLoadError, catalogOf, type Catalog } from '@/content/catalog';
import { compactOf, sampleCardIds } from '@/content/compact';
import { CardSchema } from '@/content/schema';
import { topicCard } from '@/engine/fixtures/stub-cards';
import { testDepth } from '@/test-content';
import type { Context } from '@/content/context-poles';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { CONTRAST_QUESTION, generateScenario, planAsWritten, REASK_HEAD, situationPrompt, type SituationReply, type WrittenPoint } from '@/engine/generate';
import { seeded } from '@/engine/fixtures/stub-cards';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { ownScenario } from '@/engine/own/own-test-kit';
import type { HabitRecord } from '@/engine/progress';
import { earlierHeld, heldForLookAlike, sessionContent } from '@/ui/session/sessionContent';
import type { Store } from '@/store/db';
import { pickLookAlike, pickNext, REASON, type GeneratePlan } from '@/engine/picker';
import { TERMS_VERSION } from '@/engine/sample';
import type { SessionState } from '@/engine/session';
import { KINDS } from '@/engine/variety';
import { RECOMMENDATION_NOTE } from '@/legal/provider-notice';
import type { SetupDeps } from '@/provider/current';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider, StructuredRequest } from '@/provider/types';
import { DEV_ATTEMPTS_PREFIX, type AttemptRecord } from '@/store/attempt-record';
import { forgetKeys } from '@/store/keys';
import { rawTestContent } from '@/test-content';
import App from '@/App';
import { CARDS_FAILED, CARDS_UNUSABLE, LOCAL_MODEL_FACT, REFUSED_IN_HOME, TIMED_OUT, WRITING_SITUATION, writingQuestion } from '@/ui/failures';
import { content, focusWatch, freshStore, store, whole } from '@/ui/session/session-test-kit';
import {
  COULD_NOT_WRITE,
  COULD_NOT_WRITE_NO_SEED,
  FALLBACK_SEEDS_LINE,
  REFUSED_NO_SEED,
  START_FAILED,
  WRITING,
  Writing,
} from './Writing';

// The picker as it is, watched: a test may also hand Home a plan of its own for one press.
vi.mock('@/engine/picker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/picker')>();
  return { ...actual, pickNext: vi.fn(actual.pickNext), pickLookAlike: vi.fn(actual.pickLookAlike) };
});
// The generator as it is, watched: what the writer is given (the plan and the content) is read from its calls.
vi.mock('@/engine/generate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/generate')>();
  return { ...actual, generateScenario: vi.fn(actual.generateScenario), planAsWritten: vi.fn(actual.planAsWritten) };
});

const only = (m: Record<string, unknown>) => Object.values(m)[0];
/** The replies the device accepts for PLAN on the frozen content, written for a scenario with id ID. */
const reply = only(import.meta.glob('../engine/fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('../engine/fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const ID = 'g-157';
const lookAlikeReplies = only(import.meta.glob('../../e2e/scripts/look-alike.json', { eager: true, import: 'default' })) as ScriptEntry[];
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
const good = (): ScriptEntry[] => [
  { purpose: 'generate_scenario', reply },
  ...points.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r })),
];
const badSituation = (): SituationReply => ({ ...structuredClone(reply), brief: `${reply.brief} The deal is like one we did with Microsoft.` });
const badPoint = (i: number): WrittenPoint => ({ ...structuredClone(points[i]), second: { ...points[i].second, text: 'The learner names who carries it.' } });
const HANG: ScriptEntry = { purpose: 'generate_scenario', reply: { hang: true } };
/** The answer to the fit call a plan with a point that does less and no flip is first asked (a look-alike written without its earlier scenario has no flip left). */
const FIT: ScriptEntry = { purpose: 'fit', reply: { deal_type: 'API integration partnership', topic: 'Liability caps' } };
const seed = content.seeds('guided')[0];

const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'qwen3:14b' } as const;
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [{ id: 'claude-x', name: 'Claude X' }] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

/** A provider of the given id that replays `script`, and the requests it was sent. */
function provider(script: ScriptEntry[], id: Provider['id'] = 'scripted') {
  const p = new ScriptedProvider(script);
  const requests: StructuredRequest<unknown>[] = [];
  const as: Provider = {
    id,
    model: p.model,
    listModels: () => p.listModels(),
    text: (r) => p.text(r),
    structured: (r) => {
      requests.push(r as StructuredRequest<unknown>);
      return p.structured(r);
    },
  };
  return { scripted: p, provider: as, requests };
}

/** Nothing written is kept: no scenario, no session. */
async function nothingStored() {
  expect(await store.allScenarios()).toEqual([]);
  expect(await store.unfinishedSessions()).toEqual([]);
  expect(await store.finishedSessions()).toEqual([]);
}

function renderWriting(over: Partial<Parameters<typeof Writing>[0]> & { provider: Provider }) {
  const props = {
    catalog: catalogOf(content),
    plan: PLAN,
    onCancel: vi.fn(),
    onSeedAgain: vi.fn(),
    onDraft: vi.fn(),
    ...over,
  };
  const view = render(<Writing {...props} />);
  return { ...props, view };
}

/** The app on Home, its provider the one given. */
async function renderApp(p: Provider, over: { catalog?: Catalog; level?: 'guided' | 'supported' } = {}) {
  await store.saveSettings({ ...firstRunDone, level: over.level ?? 'guided' });
  const user = userEvent.setup();
  const view = render(<App store={store} catalog={over.catalog ?? catalogOf(content)} deps={deps()} providerFor={async () => p} />);
  await screen.findByRole('button', { name: 'Give me a scenario' });
  return { user, view };
}

/**
 * The rule for ids in this file: `crypto.randomUUID` hands out the ids a test planned, in the order they are drawn.
 * The plan is one scenario, ID (the id the scripted replies are written for), unless the test sets its own with
 * `planIds`: ID for a scenario whose replies must match, `sessionId(n)` for a session, `freshScenarioId(n)` for a
 * scenario run that fails or hangs on purpose. A draw past the end of the plan throws, and is also failed in
 * `afterEach` in case the code under test caught the throw, so a second scenario nobody planned fails loudly
 * instead of silently failing the generator's checks.
 */
let plannedIds: string[] = [];
let overdrawn: string[] = [];
const planIds = (...ids: string[]) => void (plannedIds = [...ids]);
const sessionId = (n: number) => `${ID}-session-${n}`;
const freshScenarioId = (n: number) => `${ID}-fresh-${n}`;
function pinIds() {
  planIds(ID);
  overdrawn = [];
  let drawn = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
    drawn++;
    const id = plannedIds.shift();
    if (id === undefined) {
      const message = `Draw ${drawn} of crypto.randomUUID was not planned: list every scenario and session id this test draws with planIds(...).`;
      overdrawn.push(message);
      throw new Error(message);
    }
    return id as ReturnType<typeof crypto.randomUUID>;
  });
}

const door = () => screen.getByRole('button', { name: 'Give me a scenario' });

beforeEach(async () => {
  await freshStore();
  forgetKeys();
  // One scenario, ID, unless the test plans its draws itself.
  pinIds();
  vi.mocked(pickNext).mockClear();
  vi.mocked(pickLookAlike).mockClear();
});
afterEach(() => {
  expect(overdrawn, 'ids drawn beyond the test\'s plan').toEqual([]);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the door', () => {
  test('with a seed left the door starts it; with none left the same door writes one', async () => {
    planIds(sessionId(1), ID); // the seed's session, then the written scenario
    const { provider: p, scripted } = provider([HANG]);
    const first = await renderApp(p);
    await first.user.click(door());
    expect(await screen.findByText(whole(seed.ask.text))).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /Frame/ })).toBeInTheDocument();
    const open = await store.unfinishedSessions<SessionState>();
    expect(open).toHaveLength(1);
    const started = open[0];
    expect(started.scenarioId).toBe(seed.id);
    expect(scripted.calls).toEqual([]);
    cleanup();
    // The seed is finished: the same door now writes a scenario.
    await store.saveSession({ ...started, stage: 'done' });
    const second = await renderApp(p);
    await second.user.click(door());
    expect(await screen.findByText(WRITING)).toBeInTheDocument();
    await waitFor(() => expect(scripted.calls.map((c) => c.purpose)).toEqual(['generate_scenario']));
    expect(screen.queryByText("You've finished the scenarios for your level in this build.")).toBeNull();
    expect(screen.queryByRole('button', { name: 'Do one again' })).toBeNull();
  });

  test('at a level with no seed the door writes a scenario at once, and a failure there offers Try again without a reviewed scenario that does not exist', async () => {
    // The refused scenario, the seed's session, then two runs that fail on purpose.
    planIds(ID, sessionId(1), freshScenarioId(1), freshScenarioId(2));
    expect(content.seeds('supported')).toEqual([]);
    // The level has no seed, the nearest level has one: the door writes, and its failure offers the nearest level's seed.
    const refusing = provider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
    const one = await renderApp(refusing.provider, { level: 'supported' });
    await one.user.click(door());
    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_IN_HOME);
    expect(refusing.requests).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    // The reviewed scenario offered is another level's, and the screen says so.
    expect(screen.getByText(FALLBACK_SEEDS_LINE)).toBeInTheDocument();
    await one.user.click(screen.getByRole('button', { name: 'Do a reviewed scenario again' }));
    expect(await screen.findByText(whole(seed.ask.text))).toBeInTheDocument();
    const after = await store.unfinishedSessions<SessionState>();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ scenarioId: seed.id });
    cleanup();
    await freshStore();

    // No seed anywhere: a refusal and an unusable reply each offer Try again, and name no reviewed scenario.
    const noSeeds = catalogOf({ ...content, seeds: () => [] });
    const nothing = provider([
      { purpose: 'generate_scenario', reply: { fail: 'refused' } },
      ...[1, 2, 3].map((): ScriptEntry => ({ purpose: 'generate_scenario', reply: badSituation() })),
    ]);
    const two = await renderApp(nothing.provider, { level: 'supported', catalog: noSeeds });
    await two.user.click(door());
    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_NO_SEED);
    expect(screen.queryByRole('button', { name: 'Do a reviewed scenario again' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/reviewed scenario/);
    await two.user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(COULD_NOT_WRITE_NO_SEED));
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Do a reviewed scenario again' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/reviewed scenario/);
    await nothingStored();
  });

  test('a double press writes one scenario', async () => {
    const { provider: p, scripted } = provider([HANG, HANG]);
    await renderApp(p, { level: 'supported' });
    const button = door();
    act(() => {
      button.click();
      button.click();
    });
    expect(await screen.findByText(WRITING)).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(scripted.calls.map((c) => c.purpose)).toEqual(['generate_scenario']);
    expect(pickNext).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
  });

  test('the picker is given the catalog and no card is loaded until the door is pressed', async () => {
    const catalog = catalogOf(content);
    const load = vi.spyOn(catalog, 'load');
    const { provider: p } = provider([HANG]);
    const { user } = await renderApp(p, { level: 'supported', catalog });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(load).not.toHaveBeenCalled();
    expect(pickNext).not.toHaveBeenCalled();
    // The look-alike is worked out as Home loads, from the catalog too.
    for (const [input] of vi.mocked(pickLookAlike).mock.calls) expect(input.content).toBe(catalog);
    await user.click(door());
    expect(await screen.findByText(WRITING)).toBeInTheDocument();
    expect(pickNext).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pickNext).mock.calls[0][0].content).toBe(catalog);
    const plan = vi.mocked(pickNext).mock.results[0].value as GeneratePlan;
    expect(plan.source).toBe('generate');
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(new Set(load.mock.calls[0][0])).toEqual(new Set([...plan.targets.map((t) => t.habit), ...plan.topics]));
  });

  test('a provider-setup detour comes back to the same plan', async () => {
    await store.saveSettings({ ...firstRunDone, level: 'supported' });
    const { provider: p, scripted } = provider([HANG]);
    let ready = false;
    const user = userEvent.setup();
    render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => (ready ? p : null)} />);
    // Routing found no usable provider: setup first; set up later, Home.
    await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    expect(scripted.calls).toEqual([]);
    const plan = vi.mocked(pickNext).mock.results[0].value as GeneratePlan;
    ready = true;
    await user.click(screen.getByRole('radio', { name: 'Ollama' }));
    await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
    await user.click(screen.getByRole('button', { name: 'Test and save' }));
    // Straight to the waiting screen, on the plan Home passed, with no second press.
    expect(await screen.findByText(WRITING)).toBeInTheDocument();
    await waitFor(() => expect(scripted.calls).toHaveLength(1));
    expect(pickNext).toHaveBeenCalledTimes(1);
    expect(scripted.calls[0].user).toBe(situationPrompt(planAsWritten(plan, content), content, ID).user);
  });
});

describe('the waiting screen', () => {
  test('an unusable scenario reply stores nothing and starts no session', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = provider([1, 2, 3].map((): ScriptEntry => ({ purpose: 'generate_scenario', reply: badSituation() })));
    const { onDraft } = renderWriting({ provider: bad.provider });
    expect(await screen.findByRole('alert')).toHaveTextContent(COULD_NOT_WRITE);
    expect(bad.requests).toHaveLength(3);
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Do a reviewed scenario again' })).toBeInTheDocument();
    // The learner's own level has the reviewed scenario: nothing says it is another level's.
    expect(screen.queryByText(FALLBACK_SEEDS_LINE)).toBeNull();
    await nothingStored();
    expect(onDraft).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test('the step line follows the generator\'s progress', async () => {
    const p = new ScriptedProvider(good());
    const gates: (() => void)[] = [];
    const gated: Provider = {
      id: 'ollama',
      model: p.model,
      listModels: () => p.listModels(),
      text: (r) => p.text(r),
      structured: async <T,>(r: StructuredRequest<T>) => {
        await new Promise<void>((go) => gates.push(go));
        return p.structured(r);
      },
    };
    const { onDraft } = renderWriting({ provider: gated });
    const status = screen.getByRole('status');
    // The first line is the screen's heading, outside the live region; the region holds the step line.
    expect(status).not.toHaveTextContent(WRITING);
    expect(screen.getByRole('heading', { name: WRITING })).toBeInTheDocument();
    // Ollama: what to expect, shown from the start, in the lead's sentence, once.
    expect(screen.getAllByText(LOCAL_MODEL_FACT)).toHaveLength(1);
    // The screen waits for the situation only: no question is asked for here (the session writes them).
    await waitFor(() => expect(gates).toHaveLength(1));
    expect(status).toHaveTextContent(WRITING_SITUATION);
    expect(status).not.toHaveTextContent(writingQuestion(1, 3));
    act(() => gates.shift()!());
    await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(gates).toEqual([]);
  });

  test('while a local model writes, the screen says the lead\'s sentence about how long it can take', async () => {
    const hung = provider([HANG]).provider;
    renderWriting({ provider: { id: 'ollama', model: hung.model, listModels: () => hung.listModels(), text: (r) => hung.text(r), structured: (r) => hung.structured(r) } });
    expect(screen.getByText(LOCAL_MODEL_FACT)).toBeInTheDocument();
  });

  test('the fact is never on the screen twice: once while a local model writes, and once, in the alert, after a time-out', async () => {
    const { provider: scripted } = provider([{ purpose: 'generate_scenario', reply: { fail: 'timeout' } }]);
    const local: Provider = {
      id: 'ollama',
      model: scripted.model,
      listModels: () => scripted.listModels(),
      text: (r) => scripted.text(r),
      structured: (r) => scripted.structured(r),
    };
    renderWriting({ provider: local });
    const times = () => (document.body.textContent ?? '').split(LOCAL_MODEL_FACT).length - 1;
    // While writing, with a local model, the waiting line is really drawn.
    expect(screen.getByText(WRITING)).toBeInTheDocument();
    expect(times()).toBe(1);
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText(WRITING)).toBeNull();
    expect(times()).toBe(1);
    expect(alert.textContent).toBe(`${TIMED_OUT} ${LOCAL_MODEL_FACT}`);
  });

  test('no other wording of that fact is in the app', () => {
    // The one definition is in ui/failures.ts; its own test pins it there. Any other file holding a fragment is a second wording.
    const fragments = ['can take a few minutes', 'take a few minutes', 'few minutes'];
    const allowed = [join('ui', 'failures.ts'), join('ui', 'failures.test.ts')];
    const root = join(process.cwd(), 'src');
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const f = join(dir, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.(ts|tsx)$/.test(e.name) && !e.name.startsWith('Writing.test')) {
          const text = readFileSync(f, 'utf8');
          const rel = f.slice(root.length + 1);
          for (const frag of fragments) if (text.includes(frag) && !allowed.includes(rel)) found.push(`${rel}: ${frag}`);
        }
      }
    };
    walk(root);
    expect(found).toEqual([]);
  });

  test('the local-model line is shown only for Ollama', async () => {
    renderWriting({ provider: provider([HANG]).provider });
    expect(screen.getByText(WRITING)).toBeInTheDocument();
    expect(screen.queryByText(LOCAL_MODEL_FACT)).toBeNull();
  });

  test('leaving the page while a scenario is written aborts the call', async () => {
    const hanging = provider([HANG]);
    const { view } = renderWriting({ provider: hanging.provider });
    await waitFor(() => expect(hanging.requests).toHaveLength(1));
    const { signal } = hanging.requests[0];
    expect(signal?.aborted).toBe(false);
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await nothingStored();
  });

  test('a card that cannot be fetched offers Try again; one that cannot be used does not', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let offline = true;
    const { catalog, fetched } = catalogFromRaw(rawTestContent(), async (file, fallback) => {
      if (offline) throw new Error('offline');
      return fallback(file);
    });
    const fetching = provider(good());
    const user = userEvent.setup();
    const one = renderWriting({ provider: fetching.provider, catalog });
    expect(await screen.findByText(CARDS_FAILED)).toBeInTheDocument();
    expect(fetched.length).toBeGreaterThan(0);
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Back to Home' })).toBeInTheDocument();
    expect(fetching.requests).toEqual([]);
    await nothingStored();
    // Back online, Try again writes the situation and hands it over.
    offline = false;
    await user.click(retry);
    await waitFor(() => expect(one.onDraft).toHaveBeenCalledTimes(1));
    cleanup();
    await freshStore();

    // A plan naming a card the catalog does not have: the check failure, with Back to Home only.
    const unusable = provider(good());
    const two = renderWriting({
      provider: unusable.provider,
      plan: { ...PLAN, targets: [...PLAN.targets.slice(0, 2), { habit: 'a-card-that-is-gone', criterion: 'x', reason: REASON.fits }] },
    });
    expect(await screen.findByRole('heading', { name: CARDS_UNUSABLE })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    const back = screen.getByRole('button', { name: 'Back to Home' });
    expect(back).toHaveFocus();
    expect(unusable.requests).toEqual([]);
    await nothingStored();
    await user.click(back);
    expect(two.onCancel).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('an id the catalog already bundles is not used', async () => {
    vi.mocked(crypto.randomUUID).mockReset();
    vi.mocked(crypto.randomUUID)
      .mockReturnValueOnce(seed.id as ReturnType<typeof crypto.randomUUID>)
      .mockReturnValue(ID as ReturnType<typeof crypto.randomUUID>);
    const { provider: p, scripted } = provider(good());
    const { onDraft } = renderWriting({ provider: p });
    await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
    expect(vi.mocked(onDraft).mock.calls[0][0].scenarioId).toBe(ID);
    // The colleague is chosen from the id used: the second one drawn.
    expect(scripted.calls[0].user).toBe(situationPrompt(PLAN, content, ID).user);
  });

  test('a contrast-pair plan reaches the generator with the earlier scenario available', async () => {
    const paired: GeneratePlan = { ...PLAN, kind: 'contrast_pair', contrastWith: seed.id };
    const { catalog } = catalogFromRaw(rawTestContent());
    const { provider: p, scripted } = provider(good());
    const { onDraft } = renderWriting({ provider: p, catalog, plan: paired });
    await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
    expect(scripted.calls[0].user).toContain(KINDS.contrast_pair);
    expect(scripted.calls[0].user).toContain(seed.title);
    expect(vi.mocked(onDraft).mock.calls[0][0].plan.kind).toBe('contrast_pair');
  });
});

/** The development records the run left, once `n` of them are there. */
async function devRecords(n: number): Promise<AttemptRecord[]> {
  await waitFor(async () => expect(await store.devRecords(DEV_ATTEMPTS_PREFIX)).toHaveLength(n));
  return (await store.devRecords(DEV_ATTEMPTS_PREFIX)).map((r) => r.value as AttemptRecord);
}

describe('the development record of the waiting screen', () => {
  test('a situation handed over is recorded as cancelled by the screen itself, with the attempt that passed', async () => {
    const p = provider(good());
    const { onDraft } = renderWriting({ provider: p.provider, store });
    await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
    const [one] = await devRecords(1);
    expect(one).toMatchObject({ scenarioId: ID, provider: 'scripted', plan: { anchor: PLAN.anchor, habits: PLAN.targets.map((t) => t.habit) } });
    expect(one.attempts).toHaveLength(1);
    expect(one.attempts[0]).toMatchObject({ step: 'situation', ok: true });
    expect(one.outcome).toEqual({ kind: 'cancelled', handedOver: true });
  });

  test('a scenario that could not be written is recorded with each refused attempt and why it was not kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = provider([1, 2, 3].map((): ScriptEntry => ({ purpose: 'generate_scenario', reply: badSituation() })));
    renderWriting({ provider: bad.provider, store });
    expect(await screen.findByRole('alert')).toHaveTextContent(COULD_NOT_WRITE);
    const [one] = await devRecords(1);
    expect(one.attempts).toHaveLength(3);
    expect(one.attempts.every((a) => a.step === 'situation' && !a.ok && a.problems.length > 0)).toBe(true);
    expect(one.outcome).toMatchObject({ kind: 'not_kept', reason: 'unusable' });
    warn.mockRestore();
  });

  test('leaving before any attempt has come back leaves no record', async () => {
    const hanging = provider([HANG]);
    const { view } = renderWriting({ provider: hanging.provider, store });
    await waitFor(() => expect(hanging.requests).toHaveLength(1));
    view.unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(await store.devRecords(DEV_ATTEMPTS_PREFIX)).toEqual([]);
  });

  test('a record that cannot be written does not stop the session opening', async () => {
    vi.spyOn(store, 'putDevRecord').mockRejectedValue(new Error('quota'));
    const p = provider(good());
    const { onDraft } = renderWriting({ provider: p.provider, store });
    await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(store.putDevRecord).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the waiting screen: guards', () => {
  test('the heading says what is happening, outside the live region, and describes Cancel', async () => {
    renderWriting({ provider: provider([HANG]).provider });
    const heading = screen.getByRole('heading', { name: WRITING });
    expect(heading.closest('[role="status"]')).toBeNull();
    expect(heading).toHaveClass('font-semibold');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAccessibleDescription(WRITING);
    expect(screen.getByRole('status')).not.toHaveTextContent(WRITING);
    // Cancel, not the heading, has focus.
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  test('a double press on Do a reviewed scenario again starts one session', async () => {
    // A second session id is planned, so a second start would make a second record and be counted.
    planIds(ID, sessionId(1), sessionId(2));
    const refusing = provider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
    await renderApp(refusing.provider, { level: 'supported' });
    await userEvent.setup().click(door());
    const again = await screen.findByRole('button', { name: 'Do a reviewed scenario again' });
    again.focus();
    act(() => {
      again.click();
      again.click();
    });
    expect(await screen.findByText(whole(seed.ask.text))).toBeInTheDocument();
    const sessions = await store.unfinishedSessions<SessionState>();
    expect(sessions.filter((x) => x.scenarioId === seed.id)).toHaveLength(1);
    expect(sessions).toHaveLength(1);
  });

  test('while one press is pending the guarded buttons are disabled, the message holds focus, and focus returns when it clears', async () => {
    const refusing = provider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
    const release: (() => void)[] = [];
    const onSeedAgain = vi.fn(() => new Promise<void>((r) => release.push(r)));
    renderWriting({ provider: refusing.provider, onSeedAgain });
    const again = await screen.findByRole('button', { name: 'Do a reviewed scenario again' });
    again.focus();
    act(() => again.click());
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
    expect(again).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveFocus();
    await act(async () => release[0]());
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(again).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
    expect(onSeedAgain).toHaveBeenCalledTimes(1);
  });

  test('Back to Home stays enabled while a start that never settles is pending, and leaves', async () => {
    const refusing = provider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
    const onSeedAgain = vi.fn(() => new Promise<void>(() => {}));
    const { onCancel } = renderWriting({ provider: refusing.provider, onSeedAgain });
    const again = await screen.findByRole('button', { name: 'Do a reviewed scenario again' });
    act(() => again.click());
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
    expect(again).toBeDisabled();
    const back = screen.getByRole('button', { name: 'Back to Home' });
    expect(back).toBeEnabled();
    await userEvent.setup().click(back);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['rejects', () => vi.fn(() => Promise.reject(new Error('store gone')))],
    ['throws at once', () => vi.fn(() => { throw new Error('store gone'); })],
  ])('a start that %s says so, logs it and lets the learner try again', async (_n, make) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refusing = provider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
    renderWriting({ provider: refusing.provider, onSeedAgain: make() });
    const again = await screen.findByRole('button', { name: 'Do a reviewed scenario again' });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => again.click());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(START_FAILED));
    expect(START_FAILED).toBe("That scenario couldn't be started. Try again.");
    expect(warn).toHaveBeenCalled();
    expect(again).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    warn.mockRestore();
  });

  test('a double press on Try again makes one new generator run', async () => {
    planIds(ID, freshScenarioId(1)); // the second run hangs on purpose
    const p = provider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }, HANG]);
    renderWriting({ provider: p.provider });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    act(() => {
      retry.click();
      retry.click();
    });
    await waitFor(() => expect(p.requests).toHaveLength(2));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(p.requests).toHaveLength(2);
  });

});

describe('through the app', () => {
  test('cancelling while a scenario is written leaves nothing behind', async () => {
    planIds(ID, freshScenarioId(1)); // both runs hang on purpose
    const { provider: p, scripted, requests } = provider([HANG, HANG]);
    const { user } = await renderApp(p, { level: 'supported' });
    await user.click(door());
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(requests).toHaveLength(1));
    const watch = focusWatch();
    await user.click(cancel);
    expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toHaveFocus();
    watch.stop();
    expect(watch.lost).toEqual([]);
    expect(requests[0].signal?.aborted).toBe(true);
    await nothingStored();
    expect(door()).toBeEnabled();
    await user.click(door());
    expect(await screen.findByText(WRITING)).toBeInTheDocument();
    await waitFor(() => expect(scripted.calls).toHaveLength(2));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(scripted.calls).toHaveLength(2);
  });

  test('focus never rests on the page body from the press to the session\'s first stage', async () => {
    planIds(ID, sessionId(1));
    const { provider: p } = provider(good());
    const { user } = await renderApp(p);
    vi.mocked(pickNext).mockReturnValueOnce(PLAN);
    const watch = focusWatch();
    await user.click(door());
    await waitFor(() => expect(screen.getByRole('heading', { name: /Frame/ })).toHaveFocus());
    watch.stop();
    expect(watch.lost).toEqual([]);
  });

  test('a scenario with a question dropped starts a session on the questions that were written', async () => {
    planIds(ID, sessionId(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { provider: p, scripted } = provider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: points[0] },
      ...[1, 2, 3].map((): ScriptEntry => ({ purpose: 'generate_point', reply: badPoint(1) })),
      { purpose: 'generate_point', reply: points[2] },
    ]);
    const { user } = await renderApp(p);
    vi.mocked(pickNext).mockReturnValueOnce(PLAN);
    await user.click(door());
    expect(await screen.findByRole('heading', { name: /Frame/ })).toBeInTheDocument();
    // Frame opens on the situation; the questions are written while it is open, and the session is stored once they are.
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1));
    expect(scripted.calls).toHaveLength(6);
    const sessions = await store.unfinishedSessions<SessionState>();
    expect(sessions).toHaveLength(1);
    const [session] = sessions;
    expect(session.plan).toEqual([PLAN.targets[0], PLAN.targets[2]]);
    const [stored] = await store.allScenarios<Scenario>();
    expect(stored.points.map((x) => x.habit)).toEqual([PLAN.targets[0].habit, PLAN.targets[2].habit]);
    const text = document.body.textContent ?? '';
    expect(text).not.toContain(points[1].question);
    expect(text).not.toContain(content.habit(PLAN.targets[1].habit).name);
    warn.mockRestore();
  });

  test('a time-out while the scenario is written says so, then states the line of fact in the same alert, and recommends no model', async () => {
    const { provider: p } = provider([{ purpose: 'generate_scenario', reply: { fail: 'timeout' } }]);
    renderWriting({ provider: p });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(`${TIMED_OUT} ${LOCAL_MODEL_FACT}`);
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
  });

  test('a refusal and a rejected key each read as their own sentence, naming only controls on the screen', async () => {
    planIds(ID, freshScenarioId(1)); // both runs fail on purpose
    const KEY = 'Anthropic did not accept the key. Use Change provider at the top of the page to enter it again.';
    const { provider: p } = provider(
      [
        { purpose: 'generate_scenario', reply: { fail: 'refused' } },
        { purpose: 'generate_scenario', reply: { fail: 'auth' } },
      ],
      'anthropic',
    );
    const { user } = await renderApp(p, { level: 'supported' });
    await user.click(door());
    const refusal = (await screen.findByRole('alert')).textContent;
    expect(refusal).toBe(REFUSED_IN_HOME);
    // It names Try again and a reviewed scenario: both are here.
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Do a reviewed scenario again' })).toBeEnabled();
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(KEY));
    expect(screen.getByRole('alert').textContent).not.toBe(refusal);
    // It names Change provider: it is in the page's banner, and it opens setup.
    const change = within(screen.getByRole('banner')).getByRole('button', { name: 'Change provider' });
    expect(change).toBeEnabled();
    await user.click(change);
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    await nothingStored();
  });
});

// ---- Task 24: the one earlier scenario a look-alike's plan names, held from this device's store, and never one of the learner's own ----

describe('a look-alike built on a written scenario stored on this device', () => {
  const EARLIER: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'ongoing', watching: 'unwatched' };
  /** Written in a context, as this app now writes one: with its plan's industry and deal type, which a look-alike with one fact turned keeps. */
  const written = (id: string, over: Partial<Scenario> = {}): Scenario => ({ ...writtenScenario(id), context: { ...EARLIER }, industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain', ...over });
  const practisedOn = (habit: string, scenarioId: string): HabitRecord => ({
    habit, state: 'practised', evidence: [{ sessionId: `s-${scenarioId}`, scenarioId, at: 1, outcome: 'unaided', help: [], quote: '' }],
  });
  /** What the writer was given on its n-th run: the plan and the content (generateScenario's own arguments). */
  const writerGiven = (n = 0) => {
    const [, plan, given] = vi.mocked(generateScenario).mock.calls[n];
    return { plan, given };
  };
  const holds = (c: { scenario(id: string): Scenario }, id: string) => {
    try {
      c.scenario(id);
      return true;
    } catch {
      return false;
    }
  };
  /** Every run of six consecutive words in these texts, lower case, punctuation dropped. */
  const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu) ?? [];
  const runsOf = (texts: string[]) => new Set(texts.flatMap((t) => words(t).flatMap((_, i, w) => (i + 6 <= w.length ? [w.slice(i, i + 6).join(' ')] : []))));
  const runsIn = (runs: Set<string>, text: string) => [...runsOf([text])].filter((r) => runs.has(r));
  /**
   * The learner's own words in an own scenario, by field: its title, ask, text, restatement, facts (an own scenario's facts are the
   * ones its text states), each counsel's question and why, hypothetical, and each point's question and label.
   */
  const ownFields = (s: Scenario): [string, string][] => [
    ['title', s.title], ['ask', s.ask.text], ['text', s.own!.text], ['restated', s.own!.restated],
    ...s.own!.stated.map((t, i): [string, string] => [`stated ${i}`, t]),
    ...s.own!.counsel.flatMap((c, i): [string, string][] => [[`counsel ${i} question`, c.question], [`counsel ${i} why`, c.why]]),
    ['hypothetical', s.own!.hypothetical],
    ...s.points.flatMap((p, i): [string, string][] => [[`point ${i} question`, p.question], ...p.notices.map((n): [string, string] => [`point ${i} label`, n.label])]),
  ];
  /** Every six-word run of the own scenario, with the field it came from. */
  const ownRuns = (s: Scenario): Map<string, string> => new Map(ownFields(s).flatMap(([field, text]) => [...runsOf([text])].map((r): [string, string] => [r, field])));
  /** The runs of the own scenario a text holds, each named with its field: what a failing search prints. */
  const foundIn = (runs: Map<string, string>, text: string) => [...runsOf([text])].filter((r) => runs.has(r)).map((r) => `${runs.get(r)}: "${r}"`);
  /**
   * Replies the device accepts for these tests' look-alike plans (e2e/scripts/look-alike.json, a situation naming its deciding
   * fact and three points); `refuseFirst`: first a situation the device refuses, so that a re-ask is made.
   */
  const lookAlikeScript = ({ refuseFirst = false } = {}): ScriptEntry[] => {
    const entries = structuredClone(lookAlikeReplies);
    const refused = structuredClone(entries[0]);
    (refused.reply as SituationReply).brief += ' The deal is like one we did with Microsoft.';
    // The fit answer comes last, so that dropping the first entry (the situation) leaves the points: it is used only where a flip was dropped.
    return refuseFirst ? [refused, ...entries, FIT] : [...entries, FIT];
  };
  /**
   * An own scenario written for the search: every field it is searched by is at least six words, in made-up words no card holds,
   * so every field is searched and nothing is filtered out. (The shared own fixture is left as it is: other tests rest on it.)
   */
  const ownStored = (): Scenario => {
    const base = ownScenario('supported');
    const points = [
      ['Who at Quillmoor would mend the brambleweft looms afterward?', 'Named the Quillmoor loom menders and wardens'],
      ['Why must the Ostrevane tithe settle before the lantern fair?', 'Tied the Ostrevane tithe to the lantern fair'],
      ['On what terms could Ferrisage keep the brambleweft tithe whole?', 'Offered Ferrisage a brambleweft tithe on terms'],
    ];
    const own: Scenario = ScenarioSchema.parse({
      ...base,
      title: 'Ferrisage wants its brambleweft tithe from Quillmoor returned',
      ask: { name: '', role: '', text: 'Can Quillmoor hand back the brambleweft tithe before the Ostrevane lantern fair?' },
      own: {
        text: 'Ferrisage Weavers want the brambleweft tithe they paid Quillmoor returned, because two Ostrevane looms stood idle all winter. Our steward Pellisande asks whether Quillmoor may hand it back before the lantern fair.',
        restated: 'Ferrisage Weavers ask Quillmoor to return a brambleweft tithe after Ostrevane looms stood idle, and Pellisande asks about returning it.',
        stated: ['Two Ostrevane looms stood idle through the whole winter.', 'Ferrisage paid Quillmoor the brambleweft tithe in advance.'],
        counsel: [
          { word: 'what', question: 'What did the Quillmoor tithe charter promise about idle looms?', why: 'It shows whether Ferrisage was owed anything for idle Ostrevane looms.' },
          { word: 'who', question: 'Who else at Quillmoor relies on the brambleweft tithe?', why: 'Those Quillmoor wardens carry the cost if the tithe goes back.' },
        ],
        hypothetical: 'Ferrisage has already hired the Thistlemarch weavers for next winter.',
      },
      points: base.points.map((pt, i) => ({ ...pt, question: points[i][0], notices: [{ ...pt.notices[0], label: points[i][1] }] })),
    });
    // Every field is searched: each gives at least one six-word run (named when one gives none).
    const silent = ownFields(own).filter(([, text]) => runsOf([text]).size === 0).map(([field]) => field);
    expect(silent, 'fields of the own fixture with no six-word run').toEqual([]);
    // No run is a card's: a run found in a prompt is the learner's text, never a card's (named when one is shared).
    const cardRuns = runsOf([...content.habits(), ...content.topics()].map((c) => JSON.stringify(c)));
    expect([...ownRuns(own)].filter(([r]) => cardRuns.has(r)).map(([r, f]) => `${f}: "${r}"`), 'runs the own fixture shares with a card').toEqual([]);
    return own;
  };

  beforeEach(() => {
    vi.mocked(generateScenario).mockClear();
  });

  test('the writer is given that earlier scenario and no other', async () => {
    const earlier = written('g-earlier');
    const other = written('g-other', {
      title: 'Pellucid Orchard asks for a longer warranty on its cider presses',
      ask: { ...earlier.ask, text: 'Pellucid Orchard wants the warranty on the cider presses doubled before the harvest contract is signed. Can we agree to that?' },
    });
    await store.saveScenario(earlier);
    await store.saveScenario(other);
    const habits = [practisedOn('why-now', 'g-earlier')];
    const plan = pickLookAlike({ content: content.withScenarios([earlier, other]), level: 'supported', habits, finished: ['g-earlier'], rng: seeded(3) }) as GeneratePlan;
    expect(plan).toMatchObject({ kind: 'contrast_pair', contrastWith: 'g-earlier', flip: { dimension: 'leverage' } });
    const { provider: p, requests } = provider([HANG]);
    const { view } = renderWriting({ provider: p, plan, store });
    await waitFor(() => expect(requests).toHaveLength(1));
    const { given } = writerGiven();
    expect(given.scenario('g-earlier')).toEqual(earlier);
    expect(holds(given, 'g-other')).toBe(false);
    // The bundled scenarios are there as before; nothing else stored is.
    expect(holds(given, seed.id)).toBe(true);
    // What the writer is told: the earlier scenario, and nothing of the other one.
    const sent = `${requests[0].system}\n${requests[0].user}`;
    // (It records its cast, so it is given whole, as the same matter: its brief and message.)
    expect(sent).toContain('Earlier situation, written in full:');
    expect(sent).toContain(earlier.brief);
    expect(sent).toContain(earlier.ask.text);
    expect(runsIn(runsOf([other.title, other.ask.text]), sent)).toEqual([]);
    view.unmount();
  });

  test('a held earlier scenario whose cards cannot be loaded now is not given to the writer, and the waiting screen is as it is today', async () => {
    const earlier = written('g-earlier');
    await store.saveScenario(earlier);
    const plan = pickLookAlike({ content: content.withScenarios([earlier]), level: 'supported', habits: [practisedOn('why-now', 'g-earlier')], finished: [], rng: seeded(3) }) as GeneratePlan;
    expect(plan.contrastWith).toBe('g-earlier');
    // The plan's cards load; the second load (the earlier scenario's, to check it whole) fails.
    const catalog = catalogOf(content);
    const load = catalog.load;
    let loads = 0;
    catalog.load = (ids) => (loads++ === 0 ? load(ids) : Promise.reject(new CardLoadError(ids, 'fetch')));
    const { provider: p, requests } = provider([FIT, HANG]);
    const { view } = renderWriting({ provider: p, plan, store, catalog });
    // Written as a case that breaks the usual it has no flip left, so it is asked for its deal type and topic first.
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests.map((r) => r.purpose)).toEqual(['fit', 'generate_scenario']);
    expect(loads).toBe(2);
    expect(holds(writerGiven().given, 'g-earlier')).toBe(false);
    // Written as a case that breaks the usual (planAsWritten), and the screen says only that a scenario is being written.
    expect(requests[1].user).not.toContain('Earlier scenario, which this one should resemble at first:');
    expect(screen.getByRole('heading', { name: WRITING })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    view.unmount();
  });

  test("an own scenario is never held: with one stored and its habit practiced once, no plan names it and the writer's content does not hold it", async () => {
    planIds(ID, freshScenarioId(1));
    const own = ownStored();
    await store.saveScenario(own);
    await store.saveHabits([practisedOn('why-now', own.id)]);
    // (Each run has no flip left, as the own scenario is never given, and is first asked for its deal type and topic.)
    const { provider: p, requests } = provider([FIT, HANG, FIT, HANG]);
    const { user } = await renderApp(p, { level: 'supported' });
    // The look-alike, for the habit practiced once on the own scenario.
    await user.click(await screen.findByRole('button', { name: 'Try the look-alike' }));
    await waitFor(() => expect(requests.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(1));
    // Give me a scenario, after Cancel: while the card offers the look-alike, the door passes over that habit (finding (h)).
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
    await waitFor(() => expect(requests.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(2));
    const runs = [writerGiven(0), writerGiven(1)];
    expect(runs[0].plan.anchor).toBe('why-now');
    expect(runs[1].plan.anchor).not.toBe('why-now');
    for (const { plan, given } of runs) {
      expect(plan.contrastWith).not.toBe(own.id);
      expect(holds(given, own.id)).toBe(false);
    }
    // And no content the picker was given holds it.
    for (const [input] of [...vi.mocked(pickLookAlike).mock.calls, ...vi.mocked(pickNext).mock.calls]) expect(holds(input.content, own.id)).toBe(false);
    expect(await heldForLookAlike(store, catalogOf(content))).toEqual([]);
  });

  test("no text of an own scenario appears in any prompt of a written scenario's generation", async () => {
    planIds(ID, sessionId(1));
    const own = ownStored();
    // Every run of every field is searched; nothing is filtered out. The search finds the learner's words wherever they are.
    const runs = ownRuns(own);
    expect(runs.size).toBeGreaterThan(50);
    expect(foundIn(runs, `Earlier scenario: ${own.title}`)).not.toEqual([]);
    await store.saveScenario(own);
    await store.saveHabits([practisedOn('why-now', own.id)]);
    // Every kind of call a written scenario makes: a situation the device refuses (a real company named), its re-ask, then the
    // three points, written on the session screen once the situation is handed over.
    const { provider: p, requests } = provider(lookAlikeScript({ refuseFirst: true }));
    vi.spyOn(Math, 'random').mockImplementation(seeded(0));
    const { user } = await renderApp(p, { level: 'supported' });
    await user.click(await screen.findByRole('button', { name: 'Try the look-alike' }));
    await waitFor(async () => expect(await store.unfinishedSessions()).toHaveLength(1), { timeout: 4000 });
    expect(writerGiven().plan.anchor).toBe('why-now');
    const searched: string[] = requests.map((r) => (r.purpose === 'generate_scenario' && r.user.includes(REASK_HEAD) ? 'generate_scenario (re-ask)' : r.purpose));
    const kinds = ['generate_scenario', 'generate_scenario (re-ask)', 'generate_point'];
    expect(kinds.filter((k) => !searched.includes(k)), `the calls searched: ${searched.join(', ')}`).toEqual([]);
    for (const [i, r] of requests.entries()) expect(foundIn(runs, `${r.system}\n${r.user}`), `${searched[i]} (the calls searched: ${searched.join(', ')})`).toEqual([]);
  });

  test("the writer's own gate: a plan that names a scenario of the learner's own as the earlier one is written with nothing of it", async () => {
    // Built directly, not through Home (whose own gate would never make this plan): the writing screen is the second gate.
    const own = ownStored();
    await store.saveScenario(own);
    const plan = pickLookAlike({ content: content.withScenarios([own]), level: 'supported', habits: [practisedOn('why-now', own.id)], finished: [], rng: seeded(3) }) as GeneratePlan;
    expect(plan).toMatchObject({ kind: 'contrast_pair', contrastWith: own.id });
    const { provider: p, requests } = provider([HANG]);
    const { view } = renderWriting({ provider: p, plan, store });
    await waitFor(() => expect(requests).toHaveLength(1));
    const sent = `${requests[0].system}\n${requests[0].user}`;
    expect(foundIn(ownRuns(own), sent), 'runs of the own scenario in the situation prompt').toEqual([]);
    expect(sent).not.toContain('Earlier scenario, which this one should resemble at first:');
    expect(holds(writerGiven().given, own.id)).toBe(false);
    view.unmount();
  });

  test("the writer's gate asks again of the second read: a record that is the learner's own by then is not given", async () => {
    const catalog = catalogOf(content);
    const plan = { contrastWith: 'g-switch' };
    const written1 = written('g-switch');
    await store.saveScenario(written1);
    expect(await earlierHeld(catalog, store, plan)).toEqual(written1);
    // A store double: its list (the first read) answers the written scenario; by id (the second read, with its cards) it answers
    // a scenario of the learner's own under the same id.
    const own = { ...ownStored(), id: 'g-switch' };
    const switching: Store = { ...store, getScenario: async <T,>() => structuredClone(own) as T };
    expect((await heldForLookAlike(switching, catalog)).map((s) => s.id)).toEqual(['g-switch']);
    const second = await sessionContent(catalog, switching, 'g-switch');
    expect(second.kind === 'ready' && second.scenario.source).toBe('own');
    expect(await earlierHeld(catalog, switching, plan)).toBeNull();
  });

  test('when the earlier scenario cannot be used by the writer, the scenario is written without the contrast and does not ask what changed', async () => {
    const earlier = written('g-earlier');
    await store.saveScenario(earlier);
    const plan = pickLookAlike({ content: content.withScenarios([earlier]), level: 'supported', habits: [practisedOn('why-now', 'g-earlier')], finished: [], rng: seeded(3) }) as GeneratePlan;
    expect(plan).toMatchObject({ kind: 'contrast_pair', contrastWith: 'g-earlier', flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' } });
    const chosen = plan.targets[0].depth!.statement;
    // Held on Home (the index's check); on the writing screen the full check cannot be had: its cards do not load now.
    const catalog = catalogOf(content);
    const load = catalog.load;
    let loads = 0;
    catalog.load = (ids) => (loads++ === 0 ? load(ids) : Promise.reject(new CardLoadError(ids, 'fetch')));
    const { provider: p } = provider(lookAlikeScript());
    const { onDraft } = renderWriting({ provider: p, plan, store, catalog });
    await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
    const start = vi.mocked(onDraft).mock.calls[0][0];
    expect(holds(start.content, 'g-earlier')).toBe(false);
    // The questions, written on that content as the session screen writes them (useSession: the same plan, content and situation).
    const out = await generateScenario(new ScriptedProvider(lookAlikeScript().slice(1)), start.plan, start.content, start.scenarioId, { situation: start.situation });
    expect(out.ok ? [] : out.message).toEqual([]);
    if (!out.ok) return;
    const stored = out.value.scenario;
    expect(stored.kind).toBe('breaks_usual');
    expect('flipped' in stored).toBe(false);
    expect(stored.context).toEqual(plan.context);
    expect(stored.context).toEqual({ ...EARLIER, leverage: 'ours_weak' });
    expect(stored.points[0]).toMatchObject({ habit: 'why-now', depth: { statement: chosen } });
    expect(stored.points.map((x) => x.question)).not.toContain(CONTRAST_QUESTION);
  });
});

// The topics the fit call may choose among, in the content the app really writes from: a catalog that fetches each card when asked
// (as the build's catalog does), so that the content the writer is given holds only the cards loaded for it.
describe('the topics the fit call chooses among, in the app\'s partial content', () => {
  const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
  const orchard = { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false } as const;
  const LESS: GeneratePlan = { ...PLAN, level: 'supported', context: CONTEXT, targets: PLAN.targets.map((t, i) => (i === 1 ? { ...t, depth: orchard } : t)) };
  /** A catalog over the frozen cards and three more made-up topics (two the statement's habit works with, one the anchor's), fetched on demand. */
  function onDemand(failing: string[] = []) {
    const raw = rawTestContent();
    const { index, prose } = testDepth();
    const cards = [...(raw.cards as { id: string }[]), topicCard('t-mooring', ['Mooring', 'lines'], ['why-now']), topicCard('t-ballast', ['Ballast', 'trim'], ['why-now']), topicCard('t-keel', ['Keel', 'bolts'], ['who-else-is-affected'])];
    const byFile = new Map(cards.map((c) => [`${c.id}.json`, c]));
    const sample = new Set(sampleCardIds(raw.scenarios));
    const fetched: string[] = [];
    const catalog = buildCatalog({
      compact: cards.map((c) => compactOf(CardSchema.parse(c), `${c.id}.json`)),
      scenarios: raw.scenarios,
      order: raw.order,
      eager: cards.filter((c) => sample.has(c.id)),
      depth: index,
      fetchDepth: async (id) => prose[id],
      fetchCard: async (file) => {
        fetched.push(file);
        if (failing.includes(file)) throw new Error('could not reach the card');
        return JSON.parse(JSON.stringify(byFile.get(file)));
      },
    });
    return { catalog, fetched };
  }
  const FIT_DRAWN: ScriptEntry = { purpose: 'fit', reply: { deal_type: 'API integration partnership', topic: 'Liability caps' } };
  /** The topics a fit request lists (they are in its system text, the card slot). */
  const offered = (r: { system: string; user: string }) => ['Liability caps', 'Mooring lines', 'Ballast trim', 'Keel bolts'].filter((n) => `${r.system}\n${r.user}`.includes(`- ${n}`));
  /** The points as a "do less" point's: the second with a reveal that is the reason here. */
  const lessPoints = points.map((p, i) => (i !== 1 ? p : { ...p, reveal: "The 15th is tied to Ingrid's plan to announce the partnership at a trade show on the 18th, so it deserves little weight against unlimited liability here." }));

  test("in the app's partial content the fit call offers the candidate topics whose cards loaded, and only those", async () => {
    const { catalog, fetched } = onDemand();
    // Before anything is asked for, the content the app writes from does not hold them.
    const alone = await catalog.load(['who-else-is-affected', 'why-now', 'offer-a-yes-if', 'liability-caps']);
    expect(alone.topics().map((t) => t.id)).toEqual(['liability-caps']);
    const { provider: p, requests } = provider([{ purpose: 'fit', reply: { deal_type: 'data licensing deal', topic: 'Mooring lines' } }, HANG]);
    const { view } = renderWriting({ provider: p, plan: LESS, catalog });
    await waitFor(() => expect(requests).toHaveLength(2));
    // The cards fetched for it: the three candidates, each a file of the app's own origin, and nothing else beyond the plan's own.
    expect(fetched.filter((f) => f.startsWith('t-')).sort()).toEqual(['t-ballast.json', 't-keel.json', 't-mooring.json']);
    expect(requests[0].purpose).toBe('fit');
    expect(offered(requests[0])).toEqual(['Liability caps', 'Mooring lines', 'Ballast trim', 'Keel bolts']);
    // The situation is written on what was chosen, and the content it is written from holds the chosen topic's card.
    expect(`${requests[1].system}\n${requests[1].user}`).toContain('Topic: Mooring lines');
    expect(vi.mocked(generateScenario).mock.calls[0][2].topics().map((t) => t.id)).toContain('t-mooring');
    view.unmount();
  });

  test('a candidate card that fails to load is not offered and the writing goes on', async () => {
    const { catalog } = onDemand(['t-ballast.json']);
    const { provider: p, requests } = provider([FIT_DRAWN, HANG]);
    const { view } = renderWriting({ provider: p, plan: LESS, catalog });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(offered(requests[0])).toEqual(['Liability caps', 'Mooring lines', 'Keel bolts']);
    // No "could not load the cards" screen, and the waiting screen is as it always is.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    expect(screen.getByRole('heading', { name: WRITING })).toBeInTheDocument();
    view.unmount();
  });

  test('every candidate failing leaves the plan\'s own topic, and the writing goes on', async () => {
    const { catalog } = onDemand(['t-ballast.json', 't-mooring.json', 't-keel.json']);
    const { provider: p, requests } = provider([FIT_DRAWN, HANG]);
    const { view } = renderWriting({ provider: p, plan: LESS, catalog });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(offered(requests[0])).toEqual(['Liability caps']);
    expect(screen.queryByRole('alert')).toBeNull();
    view.unmount();
  });

  test('an error thrown while the candidate topic cards are looked up does not stop the writing', async () => {
    const boom = () => {
      throw new Error('the lookup broke');
    };
    const causes: [string, (c: Catalog) => Catalog][] = [
      ['the index', (c) => ({ ...c, index: boom })],
      ['the sampler', (c) => ({ ...c, sampleOnly: boom })],
      // A throw before any promise exists (not a rejected fetch): only the candidates' own load throws.
      ['a load that throws', (c) => ({ ...c, load: (ids: string[]) => (ids.length === 1 && ids[0].startsWith('t-') ? boom() : c.load(ids)) })],
      // The second load, of the plan's cards with the candidates, rejects.
      ['the load of the whole', (c) => ({ ...c, load: (ids: string[]) => (ids.length > 3 && ids.some((i) => i.startsWith('t-')) ? Promise.reject(new Error('could not put them together')) : c.load(ids)) })],
    ];
    for (const [what, make] of causes) {
      planIds(ID, freshScenarioId(1));
      const { catalog } = onDemand();
      const { provider: p, requests } = provider([FIT_DRAWN, HANG]);
      const { view } = renderWriting({ provider: p, plan: LESS, catalog: make(catalog) });
      // The writing goes on with no candidates: the fit call is made on the plan's own topic and the waiting screen stays.
      await waitFor(() => expect(requests, what).toHaveLength(2));
      expect(offered(requests[0]), what).toEqual(['Liability caps']);
      expect(screen.queryByRole('alert'), what).toBeNull();
      expect(screen.queryByText(CARDS_FAILED), what).toBeNull();
      expect(screen.getByRole('heading', { name: WRITING }), what).toBeInTheDocument();
      view.unmount();
    }
  });

  test('an error thrown by the plan helper while the candidate cards are looked up does not stop the writing either', async () => {
    planIds(ID, freshScenarioId(1));
    const { catalog } = onDemand();
    const { provider: p, requests } = provider([FIT_DRAWN, HANG]);
    vi.mocked(planAsWritten).mockImplementationOnce(() => {
      throw new Error('the plan helper broke');
    });
    const { view } = renderWriting({ provider: p, plan: LESS, catalog });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    expect(screen.getByRole('heading', { name: WRITING })).toBeInTheDocument();
    view.unmount();
  });

  test('a plan with no point that does less, and a look-alike with a turned fact, fetch no candidate card', async () => {
    planIds(ID, freshScenarioId(1));
    const plain = onDemand();
    const a = provider([HANG]);
    const first = renderWriting({ provider: a.provider, plan: { ...PLAN, level: 'supported', context: CONTEXT }, catalog: plain.catalog });
    await waitFor(() => expect(a.requests).toHaveLength(1));
    expect(plain.fetched.filter((f) => f.startsWith('t-'))).toEqual([]);
    first.view.unmount();
    const flipped = onDemand();
    const b = provider([HANG]);
    // A flip whose earlier scenario is held keeps the earlier scenario's topics: nothing is chosen, so nothing more is fetched.
    const earlier = { ...writtenScenario('g-earlier'), context: { ...CONTEXT, leverage: 'even' as const }, industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain' };
    await store.saveScenario(earlier);
    const look = { ...LESS, kind: 'contrast_pair' as const, contrastWith: 'g-earlier', flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const };
    const second = renderWriting({ provider: b.provider, plan: look, store, catalog: flipped.catalog });
    await waitFor(() => expect(b.requests.length).toBeGreaterThan(0));
    expect(b.requests.map((r) => r.purpose)).not.toContain('fit');
    expect(flipped.fetched.filter((f) => f.startsWith('t-'))).toEqual([]);
    second.view.unmount();
  });

  test('the draft handed over holds the chosen topic, and a scenario written on it names it, so a later load by the scenario holds its card', async () => {
    const { catalog } = onDemand();
    const { provider: p } = provider([{ purpose: 'fit', reply: { deal_type: 'data licensing deal', topic: 'Keel bolts' } }, { purpose: 'generate_scenario', reply }, ...points.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r }))]);
    const { onDraft } = renderWriting({ provider: p, plan: LESS, catalog });
    await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
    const start = vi.mocked(onDraft).mock.calls[0][0];
    expect(start.situation.fitted).toEqual({ deal_type: 'data licensing deal', topic: 't-keel' });
    expect(start.content.topics().map((t: { id: string }) => t.id)).toContain('t-keel');
    // The questions, written on that content as the session screen writes them (the plan as drawn, the situation handed over).
    // In the plan's order (Task 63).
    const out = await generateScenario(new ScriptedProvider(lessPoints.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r }))), start.plan, start.content, start.scenarioId, { situation: start.situation });
    expect(out.ok ? [] : out.message).toEqual([]);
    if (!out.ok) return;
    expect(out.value.scenario.topics).toEqual(['t-keel']);
    expect(out.value.scenario.deal_type).toBe('data licensing deal');
    // A later load goes by the scenario's own topics: its card is loaded for it, and the scenario passes its checks on the cards it names.
    const later = await onDemand().catalog.forScenario(out.value.scenario);
    expect(later.topics().map((t: { id: string }) => t.id)).toEqual(['t-keel']);
  });
});
