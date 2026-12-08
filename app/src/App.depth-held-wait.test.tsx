// One waiting line for the whole open of a session where the triage is built (Task 21, ruling R43). There every session that is not a
// draft goes through the depth gate before SessionView is drawn: first the gate's chunk loads (a Suspense fallback), then the gate reads
// the triages, then SessionView reads the session. Each drew its own waiting line, so the learner saw up to three lines drawn and torn
// down in turn on a first open, and two after (a node each, focus moved each time, the status read out each time). Now they all wait on
// one line, drawn once, which holds focus from the click until the session is drawn. The release build's guard is pinned the same way
// in App.depth-held-wait-release.test.tsx. Every provider here is scripted, and none is called.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { seed } from '@/ui/finished/finished-test-kit';
import { GETTING_READY } from '@/ui/session/SessionView';
import { createSession } from '@/ui/session/useSession';
import App from './App';

const HOME = 'What would you like to work on?';
const PICK_UP = 'Pick up where you left off';
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings({ termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'model-a' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  forgetKeys();
});

/** Every waiting line ever put into the page from now on, each node once, in the order they came. */
function watchWaitingLines(): { lines: Element[]; stop: () => void } {
  const lines: Element[] = [];
  const note = (n: Node) => {
    if (!(n instanceof Element)) return;
    for (const el of [n, ...n.querySelectorAll('[role="status"]')])
      if (el.getAttribute('role') === 'status' && el.textContent === GETTING_READY && !lines.includes(el)) lines.push(el);
  };
  const seen = new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach(note)));
  seen.observe(document.body, { childList: true, subtree: true });
  return { lines, stop: () => seen.disconnect() };
}

/** Holds the gate's read of the triages until `release`, from when it is armed. */
function holdTriages(s: Store) {
  const read = s.allTriages.bind(s);
  let held: Promise<void> | null = null;
  let release = () => {};
  vi.spyOn(s, 'allTriages').mockImplementation(async <T,>() => {
    if (held) await held;
    return read<T>();
  });
  return {
    arm: () => {
      held = new Promise<void>((r) => (release = r));
    },
    release: () => {
      held = null;
      release();
    },
  };
}

/** Where focus goes when the session is drawn in place of the waiting line: the stage's heading, which takes it as it shows. */
const sessionFocus = (): HTMLElement => screen.getByRole('heading', { name: 'Frame: decide what to ask' });

test.each([
  ['no triage on the device', false],
  ['a triage on the device that does not link it', true],
])(
  'where the triage is built, an ordinary session (%s) opens with one waiting line, first open and after: drawn once, holding focus',
  async (_, triage) => {
    await createSession(store, seed(), 'guided');
    if (triage) {
      const unlinked: Triage = { ...TRIAGE, step: 'depth' };
      await store.saveTriage(unlinked);
    }
    const p = new ScriptedProvider([]);
    render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage: true }} />);
    await screen.findByRole('heading', { name: HOME });
    const user = userEvent.setup();

    for (const open of ['first', 'second']) {
      const pickUp = await screen.findByRole('button', { name: new RegExp(PICK_UP) });
      const watch = watchWaitingLines();
      await user.click(pickUp);
      await screen.findByText(`Scenario: ${seed().title}`);
      watch.stop();
      // Exactly one waiting line was drawn on the way into the session, the shared one, and nothing was sent before it showed.
      expect(watch.lines, `${open} open`).toHaveLength(1);
      expect(watch.lines[0].isConnected, `${open} open`).toBe(false);
      expect(p.calls, `${open} open`).toEqual([]);
      await waitFor(() => expect(document.activeElement).toBe(sessionFocus()));
      await user.click(screen.getByRole('button', { name: 'Done for now' }));
      await screen.findByRole('heading', { name: HOME });
    }
  },
); // fails if the gate's chunk, the gate's check or the session's first read draws a waiting line of its own (R43)

test('where the triage is built, focus is on the one waiting line while the depth check runs, and on the session once it is drawn', async () => {
  await createSession(store, seed(), 'guided');
  const p = new ScriptedProvider([]);
  const hold = holdTriages(store);
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage: true }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();

  for (const open of ['first', 'second']) {
    const pickUp = await screen.findByRole('button', { name: new RegExp(PICK_UP) });
    hold.arm();
    await user.click(pickUp);
    // The check is held: one waiting line is drawn, focus is on it (not on the page), and the session is not drawn.
    const line = await screen.findByRole('status');
    expect(line.textContent, `${open} open`).toBe(GETTING_READY);
    expect(screen.getAllByText(GETTING_READY), `${open} open`).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(line));
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
    hold.release();
    await screen.findByText(`Scenario: ${seed().title}`);
    expect(screen.queryByText(GETTING_READY)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(sessionFocus()));
    expect(document.activeElement).not.toBe(document.body);
    expect(p.calls).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await screen.findByRole('heading', { name: HOME });
  }
}); // fails if the check leaves focus on the page, or the session's focus does not follow the shared line (R43)
