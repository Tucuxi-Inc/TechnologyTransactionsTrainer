// "Not quite" on a depth reading (the lead's ruling, Task 21 follow-on: "Yes, let them edit"): the issue's seed opens for the learner to
// edit before it is read again, as Bring my own does. The box holds the seed (the document's words, the learner's and fixed labels), never
// anything the model wrote; the edited text is held to OWN_TEXT_MAX and OWN_READ_MIN_WORDS, and it is what is read and what the session
// is made from. The triage's clearance is checked before the reading is asked for again. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Scenario } from '@/content/schema';
import { OWN_TEXT_MAX } from '@/content/schema';
import type { SessionState } from '@/engine/session';
import { depthSeed } from '@/engine/triage/depth';
import { asCleared, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { DEPTH_HEADING, GO_DEEP, QUESTION_TOO_LONG } from '@/ui/copy-batch-13';
import { DEPTH_EDIT_LABEL, DEPTH_READ_AGAIN } from '@/ui/copy-batch-14';
import { OWN_TOO_SHORT } from '@/ui/own/OwnPaste';
import { freshStore } from '@/ui/session/session-test-kit';
import { DepthStart } from './DepthStart';
import { TriageFlow } from './TriageFlow';
import { catalog, V } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  await store.saveSettings({ level: 'guided' });
});

const READ_REPLY = {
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
};
const READ: ScriptEntry = { purpose: 'read_own', reply: READ_REPLY };
const PLAN: ScriptEntry = {
  purpose: 'plan_own',
  reply: {
    p1: { question: 'Who will carry the loss if a breach costs more than the cap?', label: 'Named those who carry the loss' },
    p2: { question: 'What is the timing of this deal tied to for the business?', label: 'Asked what the timing depends on' },
    p3: { question: 'What would have to be true before we accept this cap?', label: 'Offered the cap on a condition' },
  },
};

const AT_DEPTH: Triage = { ...TRIAGE, id: 'tri-depth-edit', step: 'depth' };
const CAP = TRIAGE.issues[0];
const SEED = depthSeed(AT_DEPTH, CAP.id);
/** The learner's own addition, kept after the seed's words (a clause quote left in stays the document's words). */
const MINE = 'What worries me most is a breach of the customer data we hold, which would cost far more than a year of fees.';
const EDITED = `${SEED}\n\n${MINE}`;

async function toReading(p: ScriptedProvider) {
  await store.saveTriage(AT_DEPTH);
  const onSession = vi.fn();
  render(<TriageFlow store={store} catalog={catalog} provider={p} triageId={AT_DEPTH.id} onExit={vi.fn()} onSession={onSession} loadVocabulary={async () => V} />);
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  await user.click(screen.getByRole('button', { name: `${GO_DEEP} ${CAP.title}` }));
  await user.click(await screen.findByRole('button', { name: 'Not quite, let me fix it' }));
  return { onSession, user, box: await screen.findByRole('textbox', { name: DEPTH_EDIT_LABEL }) };
}

test('Not quite opens the seed to edit, with nothing the model wrote in it', async () => {
  const p = new ScriptedProvider([READ]);
  const { box } = await toReading(p);
  expect(box).toHaveValue(SEED);
  const value = (box as HTMLTextAreaElement).value;
  for (const theirs of [READ_REPLY.restated, READ_REPLY.title, READ_REPLY.hypothetical, ...READ_REPLY.stated, ...READ_REPLY.counsel.map((c) => c.question)]) {
    expect(value).not.toContain(theirs);
  }
  // Nothing more is sent while the learner edits.
  expect(p.calls.map((c) => c.purpose)).toEqual(['read_own']);
}); // fails if Not quite goes back to the list without an edit, or the box holds the model's reading

test('the edited text is what is read again, and what the depth session is made from', async () => {
  const p = new ScriptedProvider([READ, READ, PLAN]);
  const { box, onSession, user } = await toReading(p);
  await user.click(box);
  await user.keyboard('{Control>}{End}{/Control}');
  await user.paste(`\n\n${MINE}`);
  expect(box).toHaveValue(EDITED);
  await user.click(screen.getByRole('button', { name: DEPTH_READ_AGAIN }));
  await user.click(await screen.findByRole('button', { name: "That's right" }));
  await waitFor(() => expect(onSession).toHaveBeenCalledOnce());

  const reads = p.calls.filter((c) => c.purpose === 'read_own');
  expect(reads).toHaveLength(2);
  expect(reads[0].user).not.toContain(MINE);
  expect(reads[1].user).toContain(MINE);
  const session = (await store.getSession<SessionState>(onSession.mock.calls[0][0] as string))!;
  const scenario = (await store.getScenario<Scenario>(session.scenarioId))!;
  expect(scenario).toMatchObject({ source: 'own', own: { text: EDITED } });
}); // fails if the reading again, or the session, uses the seed rather than the learner's edited text

test('an edited text past OWN_TEXT_MAX, or under the reading floor, is refused and nothing is sent', async () => {
  const p = new ScriptedProvider([READ, READ]);
  const { box, user } = await toReading(p);
  const again = screen.getByRole('button', { name: DEPTH_READ_AGAIN });

  await user.clear(box);
  await user.click(box);
  await user.paste('word '.repeat(OWN_TEXT_MAX / 5 + 1));
  const long = (box as HTMLTextAreaElement).value.length;
  expect(long).toBeGreaterThan(OWN_TEXT_MAX);
  expect(screen.getByText(QUESTION_TOO_LONG(long, OWN_TEXT_MAX))).toBeInTheDocument();
  expect(again).toBeDisabled();

  await user.clear(box);
  await user.click(box);
  await user.paste('The cap is too low.');
  expect(screen.getByText(OWN_TOO_SHORT)).toBeInTheDocument();
  expect(again).toBeDisabled();
  await user.click(again);
  expect(p.calls.map((c) => c.purpose)).toEqual(['read_own']);
}); // fails if an over-long or too-short edit can be sent

test("the triage's clearance is checked before the edited text is read: on another model, nothing is sent", async () => {
  await store.saveTriage(AT_DEPTH);
  const p = new ScriptedProvider([READ, READ]);
  const onBack = vi.fn();
  // Cleared for the model the triage's notice named; the provider in hand is on another.
  Object.assign(p, { model: 'another-model' });
  render(
    <DepthStart
      store={store}
      catalog={catalog}
      provider={p}
      triage={AT_DEPTH}
      issueId={CAP.id}
      cleared={asCleared({ triageId: AT_DEPTH.id, provider: 'scripted', model: 'scripted' })}
      vocabulary={V}
      update={vi.fn()}
      onSession={vi.fn()}
      onBack={onBack}
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Not quite, let me fix it' }));
  const box = await screen.findByRole('textbox', { name: DEPTH_EDIT_LABEL });
  await user.click(box);
  await user.paste(` ${MINE}`);
  await user.click(screen.getByRole('button', { name: DEPTH_READ_AGAIN }));
  await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
  expect(p.calls.filter((c) => c.purpose === 'read_own')).toHaveLength(1);
}); // fails if the edited text is sent without the triage's clearance for this provider and model
