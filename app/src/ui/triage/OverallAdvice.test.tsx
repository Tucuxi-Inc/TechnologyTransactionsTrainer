// The overall advice (draft triage, Task 18; spec §6.10): at the top of a product document's or a question's list, the learner's advice
// to the team in five sentences or fewer, the limit shown on screen and held on the device; "not yet" with no path is pressed once,
// recorded as a press turn on the advice. A draft agreement has none. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ADVICE_TARGET } from '@/engine/triage/product';
import { PRODUCT_TRIAGE, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { ADVICE_LINE, ADVICE_OPTIONS, ADVICE_TOO_LONG, DEPTH_HEADING, DONE_SORTING, OVERALL_HEADING, SORT_HEADING } from '@/ui/copy-batch-13';
import { ADVICE_NEEDED, ADVICE_SENTENCES, SAVE_ADVICE } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const mentorLines = () => Array.from(document.querySelectorAll('[data-speaker="mentor"]')).map((e) => e.textContent);
const NO_ADVICE: Triage = { ...PRODUCT_TRIAGE, id: 'tri-advice', advice: null, turns: [] };

async function open(t: Triage, script: ScriptEntry[]) {
  await store.saveTriage(t);
  const p = new ScriptedProvider(script);
  showFlow(store, p, t.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  return { p, user: userEvent.setup() };
}
const advice = () => within(screen.getByRole('region', { name: OVERALL_HEADING }));

test('the overall advice has a five-sentence limit shown on screen, and advice past it is not saved', async () => {
  const { p, user } = await open(NO_ADVICE, []);
  expect(advice().getByText(ADVICE_LINE)).toBeInTheDocument();
  expect(advice().getByText(ADVICE_SENTENCES(0, 5))).toBeInTheDocument();
  await user.click(within(advice().getByRole('radiogroup', { name: OVERALL_HEADING })).getByRole('radio', { name: ADVICE_OPTIONS.with_changes }));
  const box = advice().getByRole('textbox', { name: OVERALL_HEADING });
  await user.type(box, 'One. Two. Three. Four. Five. Six.');
  expect(advice().getByText(ADVICE_SENTENCES(6, 5))).toBeInTheDocument();
  expect(advice().getByRole('alert')).toHaveTextContent(ADVICE_TOO_LONG(6));
  await user.click(advice().getByRole('button', { name: SAVE_ADVICE }));
  await new Promise((r) => setTimeout(r, 30));
  expect((await saved(NO_ADVICE.id)).advice).toBeNull();

  await user.clear(box);
  await user.type(box, 'Launch the pilot once the signs are up.');
  await user.click(advice().getByRole('button', { name: SAVE_ADVICE }));
  await waitFor(async () => expect((await saved(NO_ADVICE.id)).advice).toEqual({ overall: 'with_changes', text: 'Launch the pilot once the signs are up.' }));
  expect(p.calls).toEqual([]);
}); // fails if the advice is saved past ADVICE_SENTENCES_MAX sentences, or the limit is not on screen

test('"not yet" with no path is pressed once, recorded as a press turn on the advice', async () => {
  const SHIP = 'What would let the team ship?';
  const { p, user } = await open(NO_ADVICE, [{ purpose: 'press_call', reply: { weighs: 'no_path', question: SHIP } }]);
  await user.click(within(advice().getByRole('radiogroup', { name: OVERALL_HEADING })).getByRole('radio', { name: ADVICE_OPTIONS.not_yet }));
  await user.click(advice().getByRole('button', { name: SAVE_ADVICE }));
  await waitFor(() => expect(mentorLines()).toEqual([SHIP]));
  const t = await saved(NO_ADVICE.id);
  expect(t.advice).toEqual({ overall: 'not_yet', text: '' });
  expect(t.turns).toEqual([expect.objectContaining({ kind: 'press', target: ADVICE_TARGET, text: SHIP })]);
  expect(t.calls.press_call).toBe(1);
  await user.click(advice().getByRole('button', { name: SAVE_ADVICE }));
  await new Promise((r) => setTimeout(r, 30));
  expect(p.calls).toHaveLength(1);
}); // fails if the advice press is not asked with no issue, not recorded as a press turn on the advice, or asked twice

test('a product triage is not done sorting until the overall advice is chosen; a draft has no overall advice', async () => {
  const { user } = await open(NO_ADVICE, []);
  await user.click(screen.getByRole('button', { name: DONE_SORTING }));
  expect(await screen.findByText(ADVICE_NEEDED)).toBeInTheDocument();
  expect((await saved(NO_ADVICE.id)).step).toBe('sort');
  await user.click(within(advice().getByRole('radiogroup', { name: OVERALL_HEADING })).getByRole('radio', { name: ADVICE_OPTIONS.as_envisioned }));
  await user.click(advice().getByRole('button', { name: SAVE_ADVICE }));
  await waitFor(async () => expect((await saved(NO_ADVICE.id)).advice?.overall).toBe('as_envisioned'));
  await user.click(screen.getByRole('button', { name: DONE_SORTING }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
}); // fails if Done sorting skips the overall advice on a product triage

test('a draft agreement shows no overall advice', async () => {
  await open({ ...TRIAGE, id: 'tri-draft-advice' }, []);
  expect(screen.queryByRole('region', { name: OVERALL_HEADING })).toBeNull();
}); // fails if the advice is offered on a draft agreement
