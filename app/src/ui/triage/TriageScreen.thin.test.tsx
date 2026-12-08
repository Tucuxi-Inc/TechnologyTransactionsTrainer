// A typed question at the read step (draft triage, Task 21): read as thin, it is open to edit and is not sent again on its own when the
// learner comes back (finding A5); edited, the notice shows again before the edited words are sent; and a question whose notice shows
// again says why inside the notice, where a screen reader hears it (Task 16 M4). Every provider here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OWN_TEXT_MAX } from '@/content/schema';
import { THIN_LINE } from '@/engine/own/read';
import { QUESTION_TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { OWN_SEND_HEADING } from '@/legal/provider-notice';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { QUESTION_LABEL, QUESTION_TOO_LONG, RESUME_NOTICE_LINE } from '@/ui/copy-batch-13';
import { QUESTION_SEND } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { catalog, V } from './triage-ui-test-kit';
import { TriageScreen } from './TriageScreen';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const unread = (): Triage => ({ ...QUESTION_TRIAGE, step: 'read', reading: null, context: null, issues: [], order: [] });
const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const show = (t: Triage, p: ScriptedProvider) =>
  render(<TriageScreen store={store} catalog={catalog} provider={p} triageId={t.id} onExit={vi.fn()} loadVocabulary={async () => V} />);

const EDITED =
  'Harbor Retail LLC wants to text shoppers a coupon when they walk past a store, using the location their phone shares. Can we launch next month in the United States, in time for the spring sale?';
const READ = {
  purpose: 'read_own' as const,
  reply: {
    thin: false,
    title: 'Texting shoppers near a store',
    restated: 'The team wants to text a coupon to shoppers who walk past a store, using their phone location, and launch next month.',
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
  },
};

test('a question read as thin is kept as thin, offered to edit, and not sent again when the learner comes back to the step', async () => {
  // Long enough to be sent (the device's own thin check passes it), and read as thin by the model.
  const t: Triage = { ...unread(), source: { question: EDITED } };
  await store.saveTriage(t);
  const p = new ScriptedProvider([{ purpose: 'read_own', reply: { ...READ.reply, thin: true } }]);
  const first = show(t, p);
  expect(await screen.findByText(THIN_LINE)).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: QUESTION_LABEL })).toHaveValue(EDITED);
  await waitFor(async () => expect((await saved(t.id)).thin).toBe(true));
  expect(p.calls).toHaveLength(1);

  // Back to the step (a fresh screen, as Continue from Home gives): the edit is offered again and nothing is sent.
  first.unmount();
  show(await saved(t.id), p);
  expect(await screen.findByText(THIN_LINE)).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: QUESTION_LABEL })).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 50));
  expect(p.calls).toHaveLength(1);
}); // fails if a thin reading is not kept on the triage (needsReading reads again on every arrival), or no edit is offered

test('an edited question is held to the limit, and the notice shows again before the edited words are sent', async () => {
  const t = { ...unread(), thin: true as const };
  await store.saveTriage(t);
  const p = new ScriptedProvider([READ]);
  show(t, p);
  const user = userEvent.setup();
  const box = await screen.findByRole('textbox', { name: QUESTION_LABEL });
  const send = screen.getByRole('button', { name: QUESTION_SEND });
  // Unchanged, nothing to send; past the limit, the start screen's line and no Send.
  expect(send).toBeDisabled();
  await user.clear(box);
  await user.click(box);
  await user.paste('x'.repeat(OWN_TEXT_MAX + 1));
  expect(screen.getByText(QUESTION_TOO_LONG(OWN_TEXT_MAX + 1, OWN_TEXT_MAX))).toBeInTheDocument();
  expect(send).toBeDisabled();
  await user.clear(box);
  await user.click(box);
  await user.paste(EDITED);
  await user.click(send);

  // The edited words are kept, with no consent: the notice, and no call until Send.
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  expect(p.calls).toEqual([]);
  const kept = await saved(t.id);
  expect(kept.source).toEqual({ question: EDITED });
  expect(kept.consent).toBeNull();
  expect(kept.thin).toBeUndefined();
  await user.click(within(dialog).getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(p.calls).toHaveLength(1));
  expect(p.calls[0].user).toContain('using the location their phone shares');
}); // fails if the edit sends without the notice (consent kept), or the old words are sent

test("a question whose model changed says why inside its notice, where a screen reader hears it", async () => {
  const t = { ...unread(), consent: { provider: 'scripted' as const, model: 'another-model', at: 1_000 } };
  await store.saveTriage(t);
  const p = new ScriptedProvider([]);
  show(t, p);
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
  expect(screen.getAllByText(RESUME_NOTICE_LINE)).toHaveLength(1);
  expect(p.calls).toEqual([]);
}); // fails if the line sits behind the notice (inert, unheard) rather than in it
