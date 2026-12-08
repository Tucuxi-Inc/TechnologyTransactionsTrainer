// A depth session resumed on another provider or model (draft triage, Task 21, finding A1; spec §4): the session carries its triage's
// document text on every call, so it opens only once the triage's notice has been accepted for the provider and model in use. Every
// provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { QUESTION_TRIAGE, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { DEPTH_HEADING, GO_DEEP, RESUME_NOTICE_LINE, TRIAGE_CONTINUE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { NOTICE_HEADING, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { OWN_SEND_HEADING } from '@/ui/own/SendNotice';
import App from './App';

const HOME = 'What would you like to work on?';
const PICK_UP = 'Pick up where you left off';
const DONE_FOR_NOW = 'Done for now';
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

/**
 * A triage at its depth step whose first issue goes into depth on the scripted model, the session left unfinished, then back to Home.
 * Gives the app's provider switch: what `providerFor` gives from now on.
 */
async function depthSessionLeft(at: Triage): Promise<{ use: (p: Provider) => void; first: ScriptedProvider }> {
  await store.saveTriage(at);
  const first = new ScriptedProvider(SCRIPT);
  let current: Provider = first;
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => current} features={{ triage: true }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(within(await screen.findByRole('list', { name: YOUR_TRIAGES })).getByRole('button', { name: `${TRIAGE_CONTINUE} ${at.title}` }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  await user.click(screen.getByRole('button', { name: `${GO_DEEP} ${at.issues[0].title}` }));
  await user.click(await screen.findByRole('button', { name: "That's right" }));
  await user.click(await screen.findByRole('button', { name: DONE_FOR_NOW }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  await waitFor(async () => expect((await store.getTriage<Triage>(at.id))!.issues[0].depth).not.toBeNull());
  await user.click(screen.getByRole('button', { name: TRIAGE_TO_HOME }));
  await screen.findByRole('heading', { name: HOME });
  expect(first.calls.map((c) => c.purpose)).toEqual(['read_own', 'plan_own']);
  return { use: (p) => (current = p), first };
}

test('a depth session picked up on another model shows the triage notice first, makes no call until Send, and records the consent', async () => {
  const at: Triage = { ...TRIAGE, step: 'depth' };
  const { use, first } = await depthSessionLeft(at);
  const other = new ScriptedProvider([], { model: 'model-b' });
  use(other);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));

  const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
  expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
  // The session is not drawn behind the notice, so nothing of it can call; the consent still names the first model.
  expect(screen.queryByRole('button', { name: DONE_FOR_NOW })).toBeNull();
  expect(other.calls).toEqual([]);
  expect(first.calls).toHaveLength(2);
  expect((await store.getTriage<Triage>(at.id))!.consent).toMatchObject({ provider: 'scripted', model: 'scripted' });

  await user.click(within(dialog).getByRole('button', { name: 'Send' }));
  await screen.findByRole('button', { name: DONE_FOR_NOW });
  expect((await store.getTriage<Triage>(at.id))!.consent).toMatchObject({ provider: 'scripted', model: 'model-b' });

  // Picked up from Home, its exit still goes back to its triage.
  await user.click(screen.getByRole('button', { name: DONE_FOR_NOW }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
}); // fails if the app draws a resumed depth session without checking its triage's consent (DepthGate), or records consent before Send

test("Go back at the notice opens nothing, sends nothing and leaves the triage's consent as it was", async () => {
  const at: Triage = { ...TRIAGE, step: 'depth' };
  const { use } = await depthSessionLeft(at);
  const other = new ScriptedProvider([], { model: 'model-b' });
  use(other);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));
  const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
  await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
  await screen.findByRole('heading', { name: HOME });
  expect(screen.queryByRole('button', { name: DONE_FOR_NOW })).toBeNull();
  expect(other.calls).toEqual([]);
  expect((await store.getTriage<Triage>(at.id))!.consent).toMatchObject({ provider: 'scripted', model: 'scripted' });
}); // fails if Go back records the consent or opens the session

test('a depth session picked up on the same model opens with no notice, and its exit goes back to its triage', async () => {
  const at: Triage = { ...TRIAGE, step: 'depth' };
  const { first } = await depthSessionLeft(at);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));
  await screen.findByRole('button', { name: DONE_FOR_NOW });
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(screen.getByRole('button', { name: DONE_FOR_NOW }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  expect(first.calls.map((c) => c.purpose)).toEqual(['read_own', 'plan_own']);
}); // fails if a matching consent still shows the notice, or the resumed session's exit goes Home (screen.triage not set by the gate)

test("a typed question's depth session picked up on another model shows Bring my own's notice with why, inside the notice", async () => {
  const at: Triage = { ...QUESTION_TRIAGE, step: 'depth' };
  const { use } = await depthSessionLeft(at);
  const other = new ScriptedProvider([], { model: 'model-b' });
  use(other);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
  expect(other.calls).toEqual([]);
  await user.click(within(dialog).getByRole('button', { name: 'Send' }));
  await screen.findByRole('button', { name: DONE_FOR_NOW });
  expect((await store.getTriage<Triage>(at.id))!.consent).toMatchObject({ model: 'model-b' });
}); // fails if the question's resumed depth session skips the notice, or the line sits outside the dialog
