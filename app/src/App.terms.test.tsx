// The Terms of use and the Privacy notice in the app (M4 Task 7, Review Focus 4): a click-through before first use, as FabledKindred
// has. No screen of the app is usable until the current version is agreed; #terms and #privacy are read before first run and write
// nothing; a new version asks again and keeps every stored record; both texts are read later from Settings. The frozen test content.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMPORTED } from '@/ui/copy-batch-1';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { REASON, type GeneratePlan } from '@/engine/picker';
import { PRIVACY } from '@/legal/privacy';
import { TERMS, TERMS_LEAD, TERMS_NOTICE, TERMS_VERSION } from '@/legal/terms';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { openStore, type Settings, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { AGREE, AGREEMENT_HEADING, COPYRIGHT, DISAGREE, DISAGREED, TERMS_OF } from '@/ui/copy-batch-10';
import { MAPPER_ACK, NOTICES_HEADING } from '@/ui/copy-batch-11';
import { EXPLAINER_HEADING, HOW_BUILT_LINK } from '@/ui/copy-batch-6';
import type { SetupDeps } from '@/provider/current';
import { MAP_HEADING, PAST_SESSIONS_HEADING, REPLAY_HEADING } from '@/ui/copy-batch-5';
import { STORED_KEY_STEP } from '@/ui/copy-batch-9';
import { finishedOn, seed } from '@/ui/finished/finished-test-kit';
import { forgetTyped } from '@/ui/own/typed';
import { ownScenario, withOwn } from '@/engine/own/own-test-kit';
import { createSession } from '@/ui/session/useSession';
import { TERMS_LATER } from '@/ui/SettingsScreen';
import App, { type Screen as AppScreen } from './App';

const LOAD = { timeout: 5000 };
const content = testContent();
const HOME = 'What would you like to work on?';
const T = Date.UTC(2026, 9, 1, 12);
const firstRun = { startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'm' } as const;

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
  forgetTyped();
  window.history.replaceState(null, '', '/');
});

const WRITES = ['saveSettings', 'saveSession', 'saveScenario', 'saveHabits', 'saveCardCopy', 'deleteCardCopy', 'deleteScenario', 'importAll', 'eraseAll', 'putDevRecord'] as const;
const spyOnWrites = (s: Store) => WRITES.map((m) => [m, vi.spyOn(s, m)] as const);
const called = (spies: ReturnType<typeof spyOnWrites>) => spies.filter(([, spy]) => spy.mock.calls.length > 0).map(([m]) => m);
const settle = () => new Promise((r) => setTimeout(r, 50));

function scripted(): Provider {
  const s = new ScriptedProvider([]);
  return { id: 'ollama', model: 'm', listModels: vi.fn(() => s.listModels()), structured: vi.fn(s.structured.bind(s)), text: vi.fn(s.text.bind(s)) } as unknown as Provider;
}
function app(opensOn?: AppScreen) {
  const provider = scripted();
  const providerFor = vi.fn(async () => provider);
  render(<App store={store} catalog={catalogOf(content)} providerFor={providerFor} opensOn={opensOn} />);
  return { user: userEvent.setup({ delay: null }), providerFor, provider };
}
const agreement = () => screen.findByRole('dialog', { name: AGREEMENT_HEADING }, LOAD);
const agreementBody = (d: HTMLElement) => d.querySelector<HTMLElement>('[data-terms-body]')!;

/** A store as a learner of some weeks leaves it: settings, a finished session, its habit records, a scenario of their own, a kept card copy. */
async function aLearnersStore(termsAccepted: Settings['termsAccepted']) {
  await store.saveSettings({ ...firstRun, termsAccepted, theme: 'lamplight', coachSeen: ['sample-help'] });
  const { session, records } = finishedOn(seed(), 'kept-1', T);
  await store.saveSession(session);
  await store.saveHabits(records);
  await store.saveScenario({ id: 'own-1', title: 'Mine', source: 'own' } as never);
  await store.saveCardCopy('kept-1', []);
}
/** Everything stored, but the agreement and the export's own date. */
async function everythingButTheAgreement() {
  const { exportedAt: _e, settings, ...rest } = await store.exportAll();
  const { termsAccepted: _t, ...kept } = settings;
  return { settings: kept, ...rest, copy: await store.getCardCopy('kept-1') };
}

describe('the gate', () => {
  const plan: GeneratePlan = {
    source: 'generate',
    level: 'guided',
    kind: 'routine',
    targets: [{ habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh }],
    industry: 'logistics platform',
    dealType: 'API integration partnership',
    topics: ['liability-caps'],
    contrastWith: null,
    lenses: ['stakes', 'assumptions', 'adversary'],
    anchor: 'who-else-is-affected',
  };
  const done = () => finishedOn(seed(), 'past-1', T);
  /**
   * Every screen the app has, each with what shows it is open. Data a screen reads is stored before the app opens; the agreement is
   * not. The about page and the two reading routes are the exceptions, tested on their own below.
   */
  const ROUTES: Array<[name: string, make: () => Promise<AppScreen>, open: () => Promise<unknown>]> = [
    ['Welcome', async () => ({ name: 'welcome' }), () => screen.findByRole('button', { name: 'Start' }, LOAD)],
    ['the starting point', async () => ({ name: 'starting' }), () => screen.findByRole('heading', { name: 'Where are you starting from?' }, LOAD)],
    ['the sample', async () => ({ name: 'sample' }), () => screen.findByRole('heading', { name: 'A short sample' }, LOAD)],
    ['setup', async () => ({ name: 'setup', back: null }), () => screen.findByRole('heading', { name: 'Choose what powers the mentor' }, LOAD)],
    ['the passphrase step', async () => ({ name: 'storedKey', setup: { name: 'setup', back: { name: 'home' } } }), () => screen.findByRole('heading', { name: STORED_KEY_STEP }, LOAD)],
    ['Home', async () => ({ name: 'home' }), () => screen.findByRole('heading', { name: HOME }, LOAD)],
    ['Settings', async () => ({ name: 'settings', back: { name: 'home' }, provider: null }), () => screen.findByRole('heading', { name: 'Settings' }, LOAD)],
    ['the map', async () => ({ name: 'map', from: { name: 'home' } }), () => screen.findByRole('heading', { name: MAP_HEADING }, LOAD)],
    ['the explainer', async () => ({ name: 'explain', from: 'home' }), () => screen.findByRole('heading', { name: EXPLAINER_HEADING }, LOAD)],
    ['the replay', async () => ({ name: 'replay', scenario: null, session: null, back: { name: 'home' } }), () => screen.findByRole('heading', { name: REPLAY_HEADING }, LOAD)],
    [
      'a past session',
      async () => {
        const { session, records } = done();
        await store.saveSession(session);
        return { name: 'finished', scenario: seed(), session, content, cardsGone: 'unloaded', records, standing: '', back: { name: 'home' } };
      },
      () => screen.findByRole('heading', { name: `Scenario: ${seed().title}` }, LOAD),
    ],
    [
      'a finished own scenario',
      async () => {
        // The kit's own scenario with the seed's facts, so the engine's walk (finishedOn) has a fact to ask about.
        const own = ownScenario('guided', { facts: seed().facts });
        const { session, records } = finishedOn(own, 'own-past', T);
        return { name: 'ownFinished', scenario: own, session, content: withOwn(own), records, own: [{ id: own.id }] };
      },
      () => screen.findByRole('heading', { name: `Scenario: ${ownScenario().title}` }, LOAD),
    ],
    ['bringing your own', async () => ({ name: 'own', step: 'paste', raw: '', provider: scripted(), remote: false, key: 1 }), () => screen.findByRole('heading', { name: 'Bring your own' }, LOAD)],
    [
      'a session',
      async () => {
        const id = await createSession(store, seed(), 'guided');
        return { name: 'session', id, provider: scripted(), key: 1 };
      },
      () => screen.findByText(`Scenario: ${seed().title}`, {}, LOAD),
    ],
    ['the writing screen', async () => ({ name: 'writing', plan, provider: scripted(), key: 1 }), () =>
      // The writing screen's heading, or its failure's (the scripted provider has no replies): a screen heading outside the agreement.
      waitFor(() => {
        const own = screen.getAllByRole('heading', { level: 2 }).filter((h) => !h.closest('[role="dialog"]'));
        expect(own.length).toBeGreaterThan(0);
        return own;
      }, LOAD)],
    [
      'teach-back',
      async () => ({ name: 'teachBack', habit: 'offer-a-yes-if', provider: scripted(), back: { name: 'map', from: { name: 'home' } }, key: 1 }),
      () => screen.findByRole('heading', { name: content.habit('offer-a-yes-if').name }, LOAD),
    ],
  ];

  test.each(ROUTES)('the app cannot be used until the current version is agreed: %s lands on the agreement, and opens as normal after it', async (_name, make, open) => {
    await store.saveSettings(firstRun);
    const at = await make();
    const { user } = app(at);
    const dialog = await agreement();
    await settle();
    // Nothing of the screen is drawn behind it: the page's main holds the agreement alone. The header offers nothing to press but
    // the look, and the agreement covers it.
    const main = document.querySelector('main')!;
    expect(main.children).toHaveLength(1);
    expect(main.firstElementChild!.contains(dialog)).toBe(true);
    expect(within(main).queryAllByRole('heading', { level: 2 }).every((h) => dialog.contains(h))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change provider' })).toBeNull();
    expect((await store.getSettings()).termsAccepted).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: AGREE }));
    expect(await open()).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
  }, 20_000);

  test('a fresh store opens on the agreement, and Welcome follows it', async () => {
    const before = Date.now();
    const { user } = app();
    const dialog = await agreement();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: AGREE }));
    expect(await screen.findByRole('button', { name: 'Start' }, LOAD)).toBeInTheDocument();
    const stored = (await store.getSettings()).termsAccepted as { version: string; at: string };
    expect(stored.version).toBe(TERMS_VERSION);
    expect(Date.parse(stored.at)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(stored.at)).toBeLessThanOrEqual(Date.now() + 1000);
  }, 20_000);
});

test('I do not agree leaves the app unusable and says so', async () => {
  const writes = spyOnWrites(store);
  let { user } = app();
  const dialog = await agreement();
  const said = within(dialog).getByText((_, el) => el?.getAttribute('aria-live') === 'polite');
  expect(said).toHaveTextContent('');
  await user.click(within(dialog).getByRole('button', { name: DISAGREE }));
  expect(said).toHaveTextContent(DISAGREED);
  await settle();
  // Still the agreement, and nothing behind it; nothing stored.
  expect(screen.getByRole('dialog', { name: AGREEMENT_HEADING })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  expect(called(writes)).toEqual([]);
  // Opened again, it asks again.
  cleanup();
  ({ user } = app());
  await agreement();
  expect((await store.getSettings()).termsAccepted).toBeNull();
}, 20_000);

test('the agreement screen shows T0 first, in bold, above TL1', async () => {
  app();
  const dialog = await agreement();
  const body = agreementBody(dialog);
  const first = body.firstElementChild!;
  expect(first).toHaveTextContent(TERMS_NOTICE);
  expect(first.matches('strong, b') || first.querySelector('strong, b')?.textContent === TERMS_NOTICE).toBe(true);
  const lead = within(body).getByText(TERMS_LEAD);
  expect(first.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // Then the terms in full (T0 again as their first line), then the privacy notice in full, in one scrolling body, in order.
  // Compared with whitespace taken out: a list's items follow its opening words with no space between elements.
  const text = body.textContent!.replace(/\s+/g, '');
  const flat = (s: string) => s.replace(/\*\*/g, '').replace(/\n- /g, '').replace(/\s+/g, '');
  const order = [
    TERMS_NOTICE,
    TERMS_LEAD,
    TERMS_NOTICE,
    ...TERMS.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
    ...PRIVACY.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
  ].map(flat);
  let from = 0;
  for (const part of order) {
    const at = text.indexOf(part, from);
    expect(at, part.slice(0, 60)).toBeGreaterThanOrEqual(from);
    from = at + part.length;
  }
  // The footer, and no checkbox and no "read to the end".
  expect(within(dialog).getByText(`${TERMS_OF(TERMS_VERSION)} ${COPYRIGHT}`)).toBeInTheDocument();
  expect(within(dialog).queryByRole('checkbox')).toBeNull();
  expect(within(dialog).getByRole('button', { name: AGREE })).toBeEnabled();
  expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual([AGREE, DISAGREE]);
}, 20_000);

test('focus starts on the body and Tab stays in the dialog', async () => {
  const { user } = app();
  const dialog = await agreement();
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  const body = agreementBody(dialog);
  await waitFor(() => expect(body).toHaveFocus());
  const yes = within(dialog).getByRole('button', { name: AGREE });
  const no = within(dialog).getByRole('button', { name: DISAGREE });
  await user.tab();
  expect(yes).toHaveFocus();
  await user.tab();
  expect(no).toHaveFocus();
  await user.tab();
  expect(body).toHaveFocus();
  await user.tab({ shift: true });
  expect(no).toHaveFocus();
  await user.tab({ shift: true });
  await user.tab({ shift: true });
  expect(body).toHaveFocus();
  await user.tab({ shift: true });
  expect(no).toHaveFocus();
  // Escape does not close it.
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: AGREEMENT_HEADING })).toBeInTheDocument();
}, 20_000);

test('a new terms version asks again and keeps every stored record', async () => {
  await aLearnersStore({ version: '2026-11-21-draft', at: '2026-11-22T10:00:00.000Z' });
  const before = await everythingButTheAgreement();
  const { user } = app();
  const dialog = await agreement();
  expect(screen.queryByRole('heading', { name: HOME })).toBeNull();
  expect(await everythingButTheAgreement()).toEqual(before);
  await user.click(within(dialog).getByRole('button', { name: AGREE }));
  expect(await screen.findByRole('heading', { name: HOME }, LOAD)).toBeInTheDocument();
  // Every session, habit, scenario, card copy and setting kept; only the agreement is new.
  expect(await everythingButTheAgreement()).toEqual(before);
  expect(((await store.getSettings()).termsAccepted as { version: string }).version).toBe(TERMS_VERSION);
  // Opened again, it does not ask.
  cleanup();
  app();
  expect(await screen.findByRole('heading', { name: HOME }, LOAD)).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
}, 20_000);

test('a stored agreement from before the date field still counts for its version', async () => {
  // As stored before M4 Task 7: the version alone.
  await aLearnersStore(TERMS_VERSION);
  app();
  expect(await screen.findByRole('heading', { name: HOME }, LOAD)).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
  cleanup();
  // An old version, in the old form, is asked for again.
  await store.saveSettings({ termsAccepted: '2026-11-21-draft' });
  app();
  await agreement();
}, 20_000);

test('an agreement to the terms of 2026-12-02, before the licence changed, is asked for again', async () => {
  await aLearnersStore({ version: '2026-12-02', at: '2026-12-02T09:00:00.000Z' });
  app();
  const dialog = await agreement();
  expect(within(dialog).getByText(`${TERMS_OF('2026-12-07')} ${COPYRIGHT}`)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: HOME })).toBeNull();
}, 20_000);

describe('the reading routes', () => {
  test.each([
    ['#terms', TERMS_NOTICE, 'Terms of use'],
    ['#privacy', PRIVACY.sections[0].paragraphs[0], 'Privacy notice'],
    ['#notices', MAPPER_ACK, NOTICES_HEADING],
  ])('%s opens before first run and writes nothing', async (hash, line, heading) => {
    window.history.replaceState(null, '', `/${hash}`);
    const writes = spyOnWrites(store);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { providerFor, provider, user } = app();
    expect(await screen.findByRole('heading', { name: heading }, LOAD)).toBeInTheDocument();
    expect(screen.getAllByText((_, el) => el?.textContent === line).length).toBeGreaterThan(0);
    await settle();
    expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
    expect(called(writes)).toEqual([]);
    expect(providerFor).not.toHaveBeenCalled();
    expect(provider.structured).not.toHaveBeenCalled();
    expect(provider.text).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await store.getSettings()).termsAccepted).toBeNull();
    // Back: the address loses its hash, and the app opens as it would have: on the agreement, before first run.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await agreement();
    expect(window.location.hash).toBe('');
    expect(called(writes)).toEqual([]);
  }, 20_000);

  test('the notices opened from Settings before the terms are agreed (a new version) are read, and Back lands on the agreement', async () => {
    const writes = spyOnWrites(store);
    const { user } = app({ name: 'legal', doc: 'notices', back: { name: 'settings', back: { name: 'home' }, provider: null } });
    expect(await screen.findByRole('heading', { name: NOTICES_HEADING }, LOAD)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await agreement();
    expect(called(writes)).toEqual([]);
  }, 20_000);

  test('#about still opens before first run, and its Back lands on the agreement', async () => {
    window.history.replaceState(null, '', '/#about');
    const writes = spyOnWrites(store);
    const { user } = app();
    expect(await screen.findByRole('heading', { name: EXPLAINER_HEADING }, LOAD)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await agreement();
    expect(called(writes)).toEqual([]);
  }, 20_000);
});

test("both texts are read later from Settings' Legal and about, in place of the old line, and Back returns to Settings", async () => {
  await store.saveSettings({ ...firstRun, termsAccepted: { version: TERMS_VERSION, at: '2026-12-02T09:00:00.000Z' } });
  const { user } = app();
  await screen.findByRole('heading', { name: HOME }, LOAD);
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  const legal = await screen.findByRole('region', { name: 'Legal and about' }, LOAD);
  expect(within(legal).queryByText(TERMS_LATER)).toBeNull();
  for (const [link, line] of [
    ['Terms of use', TERMS.sections[0].paragraphs[0]],
    ['Privacy notice', PRIVACY.sections[0].paragraphs[0]],
    [NOTICES_HEADING, MAPPER_ACK],
  ] as const) {
    await user.click(within(await screen.findByRole('region', { name: 'Legal and about' }, LOAD)).getByRole('link', { name: link }));
    expect(await screen.findByRole('heading', { name: link }, LOAD)).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === line)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Settings' }, LOAD)).toBeInTheDocument();
  }
}, 30_000);

describe('Fix round 1', () => {
  // I1: the agreement cannot be read (a blocked or failing store read). The app asks for it: it never lets a learner in unagreed.
  test('when the stored agreement cannot be read, the agreement is shown and nothing behind it is usable', async () => {
    await store.saveSettings({ ...firstRun, termsAccepted: { version: TERMS_VERSION, at: '2026-12-02T09:00:00.000Z' } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The first read of the settings, the agreement's, fails; every read after it (the route's, the header's) works, so Home is
    // where the app would otherwise open.
    let reads = 0;
    const failing: Store = {
      ...store,
      getSettings: () => (reads++ === 0 ? Promise.reject(new Error('blocked')) : store.getSettings()),
    };
    const provider = scripted();
    render(<App store={failing} catalog={catalogOf(content)} providerFor={async () => provider} />);
    const dialog = await agreement();
    await settle();
    expect(reads).toBeGreaterThan(1);
    const main = document.querySelector('main')!;
    expect(main.children).toHaveLength(1);
    expect(main.firstElementChild!.contains(dialog)).toBe(true);
    expect(screen.queryByRole('heading', { name: HOME })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change provider' })).toBeNull();
  }, 20_000);

  /** Settings opened from Home, on a store agreed at this version, and `file` imported there through its own Import. */
  async function importInSettings(file: unknown) {
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
    const { user } = app();
    await screen.findByRole('heading', { name: HOME }, LOAD);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Import from a file' }, LOAD));
    const input = document.querySelector<HTMLInputElement>('[data-import-file]')!;
    await user.upload(input, new File([JSON.stringify(file)], 'export.json', { type: 'application/json' }));
    await user.click(await screen.findByRole('button', { name: 'Replace everything' }, LOAD));
    return user;
  }
  /** A file from another device: a finished session, its habits, a scenario, Supported, and `termsAccepted` as given. */
  async function fileWith(termsAccepted: Settings['termsAccepted']) {
    const other = await openStore();
    await other.eraseAll();
    await other.saveSettings({ ...firstRun, level: 'supported', termsAccepted });
    const { session, records } = finishedOn(seed(), 'imported-1', T);
    await other.saveSession(session);
    await other.saveHabits(records);
    await other.saveScenario({ id: 'own-imported', title: 'From the file', source: 'own' } as never);
    const file = await other.exportAll();
    await other.eraseAll();
    return file;
  }
  /** What the store holds but the agreement and the export's own date. */
  const heldButAgreement = async () => {
    const { exportedAt: _e, settings, ...rest } = await store.exportAll();
    const { termsAccepted: _t, ...kept } = settings;
    return { settings: kept, ...rest };
  };
  const fromFile = (file: Awaited<ReturnType<typeof fileWith>>) => {
    const { exportedAt: _e, settings, ...rest } = file;
    const { termsAccepted: _t, ...kept } = settings;
    return { settings: kept, ...rest };
  };

  // I2 (a): an import whose file holds an agreement to another version, or none, puts the agreement in front at once.
  test.each([
    ['another version', { version: '2026-11-21-draft', at: '2026-11-22T10:00:00.000Z' }],
    ['another version, stored before the date was kept', '2026-11-21-draft'],
    ['none', null],
  ] as const)('an import whose agreement is %s brings the agreement up at once, the imported data intact', async (_what, termsAccepted) => {
    const file = await fileWith(termsAccepted);
    await store.saveSettings({ ...firstRun, termsAccepted: { version: TERMS_VERSION, at: '2026-12-02T09:00:00.000Z' } });
    await importInSettings(file);
    const dialog = await agreement();
    expect(document.querySelector('main')!.children).toHaveLength(1);
    expect(document.querySelector('main')!.firstElementChild!.contains(dialog)).toBe(true);
    expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull();
    // The store holds what the file held: its agreement too, which is why it is asked again.
    expect(await heldButAgreement()).toEqual(fromFile(file));
    expect((await store.getSettings()).termsAccepted).toEqual(termsAccepted);
  }, 30_000);

  // I2 (b): refused, the imported data stays and the app stays gated, also when it is opened again.
  test('refusing after such an import keeps the imported data, and the app stays behind the agreement', async () => {
    const file = await fileWith(null);
    await store.saveSettings({ ...firstRun, termsAccepted: { version: TERMS_VERSION, at: '2026-12-02T09:00:00.000Z' } });
    const user = await importInSettings(file);
    const dialog = await agreement();
    await user.click(within(dialog).getByRole('button', { name: DISAGREE }));
    expect(within(dialog).getByText(DISAGREED)).toBeInTheDocument();
    await settle();
    expect(screen.getByRole('dialog', { name: AGREEMENT_HEADING })).toBeInTheDocument();
    expect(document.querySelector('main')!.children).toHaveLength(1);
    expect(await heldButAgreement()).toEqual(fromFile(file));
    expect((await store.getSettings()).termsAccepted).toBeNull();
    cleanup();
    app();
    await agreement();
    await settle();
    expect(screen.queryByRole('heading', { name: HOME })).toBeNull();
    expect(await heldButAgreement()).toEqual(fromFile(file));
  }, 30_000);

  // I2 (c): agreed, Settings is back, saying the import was done and showing the file's settings.
  test('agreeing after such an import returns to Settings with the import shown', async () => {
    const file = await fileWith({ version: '2026-11-21-draft', at: '2026-11-22T10:00:00.000Z' });
    await store.saveSettings({ ...firstRun, termsAccepted: { version: TERMS_VERSION, at: '2026-12-02T09:00:00.000Z' } });
    const user = await importInSettings(file);
    const dialog = await agreement();
    await user.click(within(dialog).getByRole('button', { name: AGREE }));
    expect(await screen.findByRole('heading', { name: 'Settings' }, LOAD)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: AGREEMENT_HEADING })).toBeNull();
    expect(await screen.findByText(IMPORTED, {}, LOAD)).toBeInTheDocument();
    // The file's level, as Settings reads it from the store.
    expect(await screen.findByRole('radio', { name: 'Supported' }, LOAD)).toBeChecked();
    expect(await heldButAgreement()).toEqual(fromFile(file));
    expect(((await store.getSettings()).termsAccepted as { version: string }).version).toBe(TERMS_VERSION);
    // Back goes Home, as after any import.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: HOME }, LOAD)).toBeInTheDocument();
  }, 30_000);

  // opensOn is for tests only: the app's entry renders <App /> without it, and no module of the app passes it.
  test('main.tsx renders <App /> with no opensOn, and nothing in the app passes it', () => {
    const main = readFileSync(join(import.meta.dirname, 'main.tsx'), 'utf8');
    expect(main).toMatch(/<App \/>/);
    expect(main).not.toMatch(/opensOn/);
    const passing: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f.name) && !/\.test\.tsx?$|test-kit|test-setup/.test(f.name) && readFileSync(p, 'utf8').includes('opensOn')) passing.push(p);
      }
    };
    walk(import.meta.dirname);
    expect(passing.map((p) => p.slice(import.meta.dirname.length + 1))).toEqual(['App.tsx']);
  });
});

// Final review M3: "Imported." is said once, where the import was done. A screen Settings opens, and the way back from it, do not say
// it again; and Back from Settings still goes Home, as after any import.
describe('after an import, a round trip from Settings', () => {
  const ROUND_TRIPS = [
    ['the terms (Legal and about)', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(within(screen.getByRole('region', { name: 'Legal and about' })).getByRole('link', { name: 'Terms of use' }));
      await screen.findByRole('heading', { name: 'Terms of use' }, LOAD);
      await user.click(screen.getByRole('button', { name: 'Back' }));
    }],
    ['the explainer', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('button', { name: HOW_BUILT_LINK }));
      await screen.findByRole('heading', { name: EXPLAINER_HEADING }, LOAD);
      await user.click(screen.getByRole('button', { name: 'Back' }));
    }],
    ['Change provider', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(within(screen.getByRole('region', { name: 'Mentor' })).getByRole('button', { name: 'Change provider' }));
      await screen.findByRole('heading', { name: 'Choose what powers the mentor' }, LOAD);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
    }],
  ] as const;

  test.each(ROUND_TRIPS)('through %s does not say "Imported." again, and Back still goes Home', async (_name, roundTrip) => {
    const agreed = { version: TERMS_VERSION, at: '2026-12-02T09:00:00.000Z' };
    const other = await openStore();
    await other.eraseAll();
    await other.saveSettings({ ...firstRun, level: 'supported', termsAccepted: agreed });
    const file = await other.exportAll();
    await other.eraseAll();
    await store.saveSettings({ ...firstRun, termsAccepted: agreed });
    // Settings is opened from a finished session's view, which the import then replaces: Back must not lead to it.
    const { session, records } = finishedOn(seed(), 'before-import', T);
    await store.saveSession(session);
    await store.saveHabits(records);
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
    const deps: SetupDeps = {
      listAnthropicModels: vi.fn(async () => ({ ok: true as const, value: [] })),
      listOllamaModels: vi.fn(async () => ({ ok: true as const, value: [{ id: 'm', name: 'm' }] })),
      check: vi.fn(async () => ({ ok: true as const, value: { ready: true as const } })),
    };
    const provider = scripted();
    render(<App store={store} catalog={catalogOf(content)} deps={deps} providerFor={async () => provider} />);
    const user = userEvent.setup({ delay: null });
    await screen.findByRole('heading', { name: HOME }, LOAD);
    await user.click(within(await screen.findByRole('list', { name: PAST_SESSIONS_HEADING }, LOAD)).getByRole('button', { name: new RegExp(seed().title) }));
    await screen.findByRole('heading', { level: 2, name: `Scenario: ${seed().title}` }, LOAD);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Import from a file' }, LOAD));
    await user.upload(document.querySelector<HTMLInputElement>('[data-import-file]')!, new File([JSON.stringify(file)], 'export.json', { type: 'application/json' }));
    await user.click(await screen.findByRole('button', { name: 'Replace everything' }, LOAD));
    expect(await screen.findByText(IMPORTED, {}, LOAD)).toBeInTheDocument();

    await roundTrip(user);
    expect(await screen.findByRole('heading', { name: 'Settings' }, LOAD)).toBeInTheDocument();
    // Settings has read the store again (the file's level), and says nothing of the import.
    expect(await screen.findByRole('radio', { name: 'Supported' }, LOAD)).toBeChecked();
    expect(screen.queryByText(IMPORTED)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: HOME }, LOAD)).toBeInTheDocument();
  }, 30_000);
});

test('after Erase everything the app asks for the agreement again', async () => {
  await store.saveSettings({ ...firstRun, termsAccepted: { version: TERMS_VERSION, at: '2026-12-02T09:00:00.000Z' } });
  const { user } = app();
  await screen.findByRole('heading', { name: HOME }, LOAD);
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.click(await screen.findByRole('button', { name: 'Erase everything' }, LOAD));
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  const dialog = await agreement();
  await user.click(within(dialog).getByRole('button', { name: AGREE }));
  expect(await screen.findByRole('button', { name: 'Start' }, LOAD)).toBeInTheDocument();
}, 20_000);
