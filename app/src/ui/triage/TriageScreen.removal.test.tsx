// Go back at a fresh triage's notice (the lead's rulings on A7 and the typed question, Task 21 follow-on): only the first notice, before
// any was accepted, removes the triage. A fresh question sent, read as thin and edited shows the notice again (its consent is cleared);
// Go back there keeps the triage, since its words were already sent once. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { THIN_LINE } from '@/engine/own/read';
import { QUESTION_TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { OWN_SEND_HEADING } from '@/legal/provider-notice';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { QUESTION_LABEL } from '@/ui/copy-batch-13';
import { QUESTION_SEND } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { catalog, V } from './triage-ui-test-kit';
import { TriageScreen } from './TriageScreen';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const ASKED =
  'Harbor Retail LLC wants to text shoppers a coupon when they walk past one of its stores. Can we launch the program next month, in time for the spring sale, across the whole of the United States?';
const EDITED = `${ASKED} The texts would use the location their phone shares.`;
/** A reading the model calls thin (as TriageScreen.thin.test.tsx's): the screen offers the question to edit. */
const THIN_REPLY = {
  thin: true,
  title: 'Texting shoppers near a store',
  restated: 'The team wants to text a coupon to shoppers who walk past a store, and launch next month.',
  stated: ['The team wants to text shoppers near a store.', 'Launch is next month.'],
  counsel: [
    { word: 'what', question: 'What consent do the shoppers give?', why: 'Texts need it.' },
    { word: 'who', question: 'Who sends the texts?', why: 'They carry the rules.' },
  ],
  audience: 'business colleague',
  sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 1 },
  hypothetical: 'The shoppers never agreed to texts.',
  cards: [
    { id: 'who-else-is-affected', why: 'Shoppers live with the texts.' },
    { id: 'why-now', why: 'Next month is close.' },
  ],
};
const fresh: Triage = { ...QUESTION_TRIAGE, step: 'read', reading: null, context: null, issues: [], order: [], consent: null, source: { question: ASKED } };

function show(p: ScriptedProvider) {
  const onExit = vi.fn();
  const onRemoved = vi.fn();
  render(
    <TriageScreen store={store} catalog={catalog} provider={p} triageId={fresh.id} onExit={onExit} onRemoved={onRemoved} fresh loadVocabulary={async () => V} />,
  );
  return { onExit, onRemoved, user: userEvent.setup() };
}

test('Go back at the first notice of a fresh question removes it and says it was a question', async () => {
  await store.saveTriage(fresh);
  const p = new ScriptedProvider([]);
  const { onExit, onRemoved, user } = show(p);
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
  await waitFor(() => expect(onRemoved).toHaveBeenCalledWith('question'));
  expect(onExit).not.toHaveBeenCalled();
  expect(await store.getTriage(fresh.id)).toBeUndefined();
  expect(p.calls).toEqual([]);
}); // fails if a fresh triage's first Go back keeps it

test('a screen opened as fresh whose triage already holds a consent (the model changed since) keeps it on Go back', async () => {
  // As when the learner accepted the notice, changed the model in Settings, and the app opened the same triage again.
  const agreed: Triage = { ...fresh, consent: { provider: 'scripted', model: 'another-model', at: 1 } };
  await store.saveTriage(agreed);
  const p = new ScriptedProvider([]);
  const { onExit, onRemoved, user } = show(p);
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
  await waitFor(() => expect(onExit).toHaveBeenCalledOnce());
  expect(onRemoved).not.toHaveBeenCalled();
  expect(await store.getTriage<Triage>(fresh.id)).toEqual(agreed);
  expect(p.calls).toEqual([]);
}); // fails if a triage whose notice was accepted before is removed at a later notice

test('Go back at the notice an edited question shows again keeps the triage', async () => {
  await store.saveTriage(fresh);
  const p = new ScriptedProvider([{ purpose: 'read_own', reply: THIN_REPLY }]);
  const { onExit, onRemoved, user } = show(p);
  await user.click(within(await screen.findByRole('dialog', { name: OWN_SEND_HEADING })).getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(THIN_LINE)).toBeInTheDocument();
  const box = screen.getByRole('textbox', { name: QUESTION_LABEL });
  await user.clear(box);
  await user.click(box);
  await user.paste(EDITED);
  await user.click(screen.getByRole('button', { name: QUESTION_SEND }));

  const again = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  expect((await store.getTriage<Triage>(fresh.id))!.consent).toBeNull();
  await user.click(within(again).getByRole('button', { name: 'Go back' }));
  await waitFor(() => expect(onExit).toHaveBeenCalledOnce());
  expect(onRemoved).not.toHaveBeenCalled();
  expect((await store.getTriage<Triage>(fresh.id))!.source).toEqual({ question: EDITED });
  expect(p.calls.map((c) => c.purpose)).toEqual(['read_own']);
}); // fails if Go back removes a triage whose notice was accepted on this screen before
