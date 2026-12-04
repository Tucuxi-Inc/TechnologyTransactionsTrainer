// Home opens a finished session on the learner's own scenario in the read-only view: no provider asked for on the way,
// nothing written by opening, reading or leaving, Back and Delete returning to Home with focus where Home puts it, and a
// scenario gone from the store behind the open view leading back to Home without its row and without an error.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf, type Catalog } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import type { Provider } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { DELETE_OWN_LINE } from '@/ui/own/DeleteOwn';
import { forgetTyped } from '@/ui/own/typed';
import { CARDS_CHANGED, FINISHED_LINE } from '@/ui/own/OwnFinished';
import { walkOwnToTheEnd, type FinishedFixture } from '@/ui/own/finished-test-kit';
import { adjustment } from '@/engine/levels';
import { startSession, type Outcome, type SessionState } from '@/engine/session';
import { RAISED_LINE } from '@/ui/Home';
import { PAST_SESSIONS_EMPTY } from '@/ui/copy-batch-5';
import App from './App';

const content = testContent();
let walked: FinishedFixture;
beforeAll(async () => {
  walked = await walkOwnToTheEnd();
}, 120_000);

let store: Store;
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true } as const;

/** The finished fixture as a second scenario with its own session, so Home has two rows. */
const second = (): FinishedFixture => ({
  ...walked,
  scenario: { ...walked.scenario, id: 'own-two', title: 'A second situation of mine' },
  session: { ...walked.session, id: 'sess-two', scenarioId: 'own-two' },
});

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveScenario(walked.scenario);
  await store.saveSession(walked.session);
  await store.saveHabits(walked.records);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
  forgetTyped();
});

/** Everything the store holds, with the time of the export left out, and the development records. */
async function rows() {
  const { exportedAt: _at, ...all } = await store.exportAll();
  return { ...all, dev: await store.devRecords('') };
}

const okProvider = { id: 'ollama', model: 'm' } as unknown as Provider;
const titleHeading = () => screen.findByRole('heading', { name: `Scenario: ${walked.scenario.title}` });

async function home(opts: { providerFor?: (s: Store) => Promise<Provider | null>; catalog?: Catalog } = {}) {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'm' } as never);
  const providerFor = vi.fn(opts.providerFor ?? (async () => okProvider));
  render(<App store={store} catalog={opts.catalog ?? catalogOf(content)} providerFor={providerFor} />);
  await screen.findByRole('heading', { name: 'Your own scenarios' }, { timeout: 5000 });
  return { providerFor, user: userEvent.setup() };
}

const openButton = (title = walked.scenario.title) => screen.getByRole('button', { name: `Open ${title}` });

describe('Open from Home', () => {
  test.each([
    ['no provider is set', null],
    ['the key was lost in a reload', 'anthropic'],
  ] as const)('Open shows the view with no provider set, and after a reload that lost the key (%s)', async (_name, saved) => {
    await store.saveSettings({ ...firstRunDone, ...(saved ? { provider: saved, model: 'claude-x' } : {}) } as never);
    const providerFor = vi.fn(async () => null);
    const warn = vi.spyOn(console, 'warn');
    render(<App store={store} catalog={catalogOf(content)} providerFor={providerFor} />);
    // The app lands on setup, as it does without a provider; the learner gets to Home from there.
    const user = userEvent.setup();
    const out = await screen.findByRole('button', { name: saved ? 'Cancel' : /later/i });
    await user.click(out);
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    const before = await rows();
    const asked = providerFor.mock.calls.length;
    await user.click(openButton());
    expect(await titleHeading()).toBeInTheDocument();
    expect(screen.getByText(FINISHED_LINE)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Your session, read back' })).toBeInTheDocument();
    // No provider was asked for on the way, and opening wrote nothing.
    expect(providerFor.mock.calls.length).toBe(asked);
    expect(await rows()).toEqual(before);
    expect(warn).not.toHaveBeenCalled();
  });

  test('a reload on the open view leaves every store\'s rows equal', async () => {
    const { user } = await home();
    await user.click(openButton());
    await titleHeading();
    const before = await rows();
    cleanup();
    render(<App store={store} catalog={catalogOf(content)} providerFor={async () => okProvider} />);
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    expect(await rows()).toEqual(before);
  });

  describe('which finished session opens', () => {
    const OLD = 'OLDER ADVICE: wait for the signed order form.';
    const NEW = 'NEWER ADVICE: offer the exit with a condition.';
    const sessionWith = (id: string, updatedAt: number, draft: string) => ({ ...walked.session, id, updatedAt, draft, variantReply: `${draft} (reply)` });

    test.each([
      ['older saved first', true],
      ['newer saved first', false],
    ] as const)('a scenario with two finished sessions opens the newest (%s)', async (_n, oldFirst) => {
      const base = walked.session.updatedAt + 10;
      const old = sessionWith('s-old', base, OLD);
      const newer = sessionWith('s-new', base + 10, NEW);
      for (const s of oldFirst ? [old, newer] : [newer, old]) await store.saveSession(s);
      const { user } = await home();
      await user.click(openButton());
      await titleHeading();
      expect(screen.getByRole('region', { name: 'Your advice' })).toHaveTextContent(NEW);
      expect(document.body.textContent).toContain(`${NEW} (reply)`);
      expect(document.body.textContent).not.toContain('OLDER ADVICE');
    });

    test('a scenario whose newest session is unfinished and which has an older finished one offers Open, and Open shows the finished one', async () => {
      const unfinished = { ...walked.session, id: 's-open', stage: 'analyse' as const, updatedAt: walked.session.updatedAt + 50, draft: 'UNFINISHED WORDS' };
      await store.saveSession(unfinished);
      const { user } = await home();
      await user.click(openButton());
      await titleHeading();
      expect(screen.getByRole('region', { name: 'Your advice' })).toHaveTextContent(walked.session.draft!);
      expect(document.body.textContent).not.toContain('UNFINISHED WORDS');
    });
  });

  test('the cards cannot be loaded: the view opens with the stored parts and the one line, and nothing is written, not even a mark', async () => {
    const base = catalogOf(content);
    const catalog = { ...base, load: () => Promise.reject(new Error('offline')) } as Catalog;
    const { user } = await home({ catalog });
    const before = await rows();
    await user.click(openButton());
    expect(await titleHeading()).toBeInTheDocument();
    expect(screen.getByText(CARDS_CHANGED)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await rows()).toEqual(before);
    expect((await store.getSession(walked.session.id) as { cannotOpen?: boolean }).cannotOpen).toBeUndefined();
  });

  test("Back returns to Home with focus on that row's Open", async () => {
    const { user } = await home();
    await user.click(openButton());
    await titleHeading();
    const before = await rows();
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    await waitFor(() => expect(openButton()).toHaveFocus());
    expect(await rows()).toEqual(before);
  });

  test('deleting from the view returns to Home without the row, with focus where a delete on Home puts it', async () => {
    const two = second();
    await store.saveScenario(two.scenario);
    await store.saveSession(two.session);
    const { user } = await home();
    // The first row's delete: focus goes to the next row's Delete, as on Home.
    await user.click(openButton());
    await titleHeading();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText(DELETE_OWN_LINE)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete this scenario' }));
    await screen.findByRole('heading', { name: 'Your own scenarios' });
    expect(screen.queryByText(walked.scenario.title)).toBeNull();
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Your own scenarios' })).getByRole('button', { name: 'Delete' })).toHaveFocus());
    expect(await store.getScenario(walked.scenario.id)).toBeUndefined();
    expect(await store.getSession(walked.session.id)).toBeUndefined();
    // The only one left: no row, and Home's heading, as on Home.
    await user.click(openButton(two.scenario.title));
    await screen.findByRole('heading', { name: `Scenario: ${two.scenario.title}` });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete this scenario' }));
    const main = await screen.findByRole('heading', { name: 'What would you like to work on?' });
    await waitFor(() => expect(main).toHaveFocus());
    expect(screen.queryByRole('heading', { name: 'Your own scenarios' })).toBeNull();
  });

  describe('a scenario deleted in another tab while the view is open leads back to Home without its row and with no error', () => {
    // Ruling of 2026-11-24: Home has no line for a deleted scenario and none is written or borrowed. The view keeps
    // showing what it holds until the learner acts; it writes nothing and throws nothing.
    const gone = async () => {
      await store.deleteScenario(walked.scenario.id);
    };
    /**
     * Home as it shows now has no alert, no title and no text of the scenario, and says nothing a plain first load of
     * the app on the same store does not: no status, notice or borrowed line of any kind.
     */
    const settled = async () => {
      await screen.findByRole('heading', { name: "Habits you've practiced" });
      // Past sessions reads its own rows after Home: with the scenario's only session gone, it says there are none (M51).
      await screen.findByText(PAST_SESSIONS_EMPTY);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByText(walked.scenario.title)).toBeNull();
      expect(document.body.textContent).not.toContain(walked.scenario.own!.text);
      const shown = document.body.textContent;
      cleanup();
      render(<App store={store} catalog={catalogOf(content)} providerFor={async () => okProvider} />);
      await screen.findByRole('heading', { name: "Habits you've practiced" });
      await screen.findByText(PAST_SESSIONS_EMPTY);
      expect(shown).toBe(document.body.textContent);
    };

    test('Back', async () => {
      const err = vi.spyOn(console, 'error');
      const { user } = await home();
      await user.click(openButton());
      await titleHeading();
      await gone();
      await user.click(screen.getByRole('button', { name: 'Back to Home' }));
      await screen.findByRole('heading', { name: 'What would you like to work on?' });
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Your own scenarios' })).toBeNull());
      await settled();
      expect(err).not.toHaveBeenCalled();
    });

    test("the view's Delete, asked and confirmed", async () => {
      const err = vi.spyOn(console, 'error');
      const { user } = await home();
      await user.click(openButton());
      await titleHeading();
      await gone();
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByRole('button', { name: 'Delete this scenario' }));
      await screen.findByRole('heading', { name: 'What would you like to work on?' });
      await settled();
      expect(err).not.toHaveBeenCalled();
    });

    test('a reload', async () => {
      const err = vi.spyOn(console, 'error');
      const { user } = await home();
      await user.click(openButton());
      await titleHeading();
      await gone();
      cleanup();
      render(<App store={store} catalog={catalogOf(content)} providerFor={async () => okProvider} />);
      await screen.findByRole('heading', { name: 'What would you like to work on?' });
      await settled();
      expect(err).not.toHaveBeenCalled();
    });

    test('the session gone while the scenario stays (opened, then removed) also lands on Home with no Open', async () => {
      const { user } = await home();
      await user.click(openButton());
      await titleHeading();
      await store.deleteScenario(walked.scenario.id);
      await store.saveScenario(walked.scenario);
      await user.click(screen.getByRole('button', { name: 'Back to Home' }));
      await screen.findByRole('heading', { name: 'Your own scenarios' });
      expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
    });
  });
});

test('a raise that deleting from the view makes possible is not applied as Home comes back after the delete', async () => {
  // Shown, then the own session (not shown), then shown: no raise until the own one goes.
  const seed = content.seeds('guided')[0];
  const done = (id: string, at: number, outcome: Outcome, s: SessionState = startSession(seed, 'supported', at, id)): SessionState => ({
    ...s,
    stage: 'done',
    updatedAt: at,
    points: s.points.map((p) => ({ ...p, done: true, outcome })),
  });
  await store.saveSession(done('seed-a', 1, 'shown'));
  await store.saveSession(done(walked.session.id, 2, 'unaided', walked.session));
  await store.saveSession(done('seed-b', 3, 'shown'));
  await store.saveSettings({ ...firstRunDone, level: 'supported', provider: 'ollama', model: 'm' } as never);
  render(<App store={store} catalog={catalogOf(content)} providerFor={vi.fn(async () => okProvider)} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: `Open ${walked.scenario.title}` }, { timeout: 5000 }));
  await titleHeading();
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  await user.click(screen.getByRole('button', { name: 'Delete this scenario' }));
  await screen.findByRole('button', { name: 'Give me a scenario' });
  const s = await store.getSettings();
  expect(adjustment(await store.finishedSessions<SessionState>(), s)).toEqual({ kind: 'raise', to: 'guided' });
  expect(s.level).toBe('supported');
  expect(screen.queryByText(RAISED_LINE)).toBeNull();
  // Leaving that Home for Change provider and cancelling comes back to an ordinary Home visit, which applies the raise.
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(await screen.findByText(RAISED_LINE)).toBeInTheDocument();
  expect((await store.getSettings()).level).toBe('guided');
});
