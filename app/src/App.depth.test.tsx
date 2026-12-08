// Depth from a triage in the app (draft triage, Task 19; spec §6.6): Go deep opens the mentor's reading and planning of the issue's
// seed, then the session itself, unchanged; leaving the session comes back to the triage, where the row says where it stands. Every
// provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, ModelInfo } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { DEPTH_HEADING, DEPTH_OUTCOME, GO_DEEP, TRIAGE_CONTINUE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import App from './App';

const HOME = 'What would you like to work on?';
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

const SCRIPT: ScriptEntry[] = [
  {
    purpose: 'read_own',
    reply: {
      thin: false,
      title: 'A cap on liability that may be too low',
      restated: 'We act for the customer on a services agreement whose cap on liability may be too low for a breach of our data. The lawyer has to decide what to ask for.',
      stated: ['The cap is set by the fees paid.', 'The customer wants a higher cap for data breaches.'],
      counsel: [
        { word: 'what', question: 'What would a breach of our data cost us?', why: 'The cost sets how far the cap falls short.' },
        { word: 'who', question: 'Who else would carry the loss above the cap?', why: 'They live with whatever is agreed.' },
      ],
      audience: 'business colleague',
      sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 1 },
      hypothetical: 'The other side will not move the cap at all.',
      cards: [
        { id: 'who-else-is-affected', why: 'Others carry the loss the cap leaves.' },
        { id: 'why-now', why: 'The timing of the deal shapes what can be asked.' },
        { id: 'offer-a-yes-if', why: 'A higher cap for data alone sits between yes and no.' },
      ],
    },
  },
  {
    purpose: 'plan_own',
    reply: {
      p1: { question: 'Who will carry the loss if a breach costs more than the cap?', label: 'Named those who carry the loss' },
      p2: { question: 'What is the timing of this deal tied to for the business?', label: 'Asked what the timing depends on' },
      p3: { question: 'What would have to be true before we accept this cap?', label: 'Offered the cap on a condition' },
    },
  },
];

test('a depth session opens from the triage, and leaving it comes back to the triage with the row showing where it stands', async () => {
  const at: Triage = { ...TRIAGE, step: 'depth' };
  await store.saveTriage(at);
  const p = new ScriptedProvider(SCRIPT);
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage: true }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(within(await screen.findByRole('list', { name: YOUR_TRIAGES })).getByRole('button', { name: `${TRIAGE_CONTINUE} ${at.title}` }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });

  const cap = at.issues[0];
  await user.click(screen.getByRole('button', { name: `${GO_DEEP} ${cap.title}` }));
  await user.click(await screen.findByRole('button', { name: "That's right" }));
  // The session itself, as any own session opens.
  await user.click(await screen.findByRole('button', { name: 'Done for now' }));

  // Back on the triage, not Home: the row says its session is not finished yet.
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  expect(screen.queryByRole('heading', { name: HOME })).toBeNull();
  expect(await within(screen.getByRole('article', { name: cap.title })).findByText(DEPTH_OUTCOME.unfinished)).toBeInTheDocument();
  await waitFor(async () => expect((await store.getTriage<Triage>(at.id))!.issues[0].depth).not.toBeNull());
  expect(p.calls.map((c) => c.purpose)).toEqual(['read_own', 'plan_own']);
}); // fails if the depth session's exit goes Home rather than back to its triage
