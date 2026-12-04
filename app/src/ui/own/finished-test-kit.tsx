// Test support for the tests of the finished view of an own session, imported by tests only: a finished own session walked
// through the real session screen on a scripted provider, taken out of the store as plain data (the scenario, the session
// and the habit records), so a test can put it in a fresh store and show it. Nothing the app ships imports it.
import { screen, waitFor, within, cleanup } from '@testing-library/react';
import type { Scenario } from '@/content/schema';
import { ownAt, ownScenario, PLAN } from '@/engine/own/own-test-kit';
import type { HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import type { ScriptEntry } from '@/provider/scripted';
import { OWN_ADVISE_HEADING, OWN_DRAFT_LABEL } from '@/ui/session/AdviseStage';
import { freshStore, mount, narrativeSettled, saved, send, store } from '@/ui/session/session-test-kit';
import { HYPOTHETICAL_LABEL, RAISED_HEADING } from './OwnReflect';

/** What a finished own session is made of, as plain data. */
export interface FinishedFixture {
  scenario: Scenario;
  session: SessionState;
  records: HabitRecord[];
}

export const ACK1 = 'You named support and finance as the ones who carry the exit.';
export const ACK3 = 'You offered a way out with a condition the customer can meet.';
export const FOLLOW = 'What would the teams who keep working with this customer need from you?';
export const DRAFT_NOTE = 'The draft leads with the ask and stays short, which suits a client; it could use what you know about who signed.';
export const VARIANT_NOTE = 'The change bears on your question about who signed, and on who else is affected by the exit.';
export const NARRATIVE = 'Your answers were strongest on who carries the exit.';
export const HIT1 = 'Support and finance carry the cost after the exit.';
export const HIT3 = 'Yes, if the customer pays the remaining months.';
export const DRAFT = 'Short answer: not yet. I need to know who signed before we agree.';
export const REPLY = 'I would ask whether the new vendor changes the timing.';
export const KNOWN_Q = 'Who signed the order form?';
export const KNOWN_A = 'The sales lead did.';
export const FIND_OUT_Q = 'When does the quarter close?';

const readOf = (shown: boolean, quote = ''): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [{ shown, quote }], gap: shown ? 'none' : 'missing_idea', touched: [] },
});

const script = (withReply: boolean): ScriptEntry[] => [
  readOf(false),
  { purpose: 'follow_up', reply: FOLLOW },
  readOf(true, 'Support and finance carry'),
  { purpose: 'acknowledge', reply: ACK1 },
  readOf(true, 'Yes, if the customer pays'),
  { purpose: 'acknowledge', reply: ACK3 },
  { purpose: 'draft_note', reply: { note: DRAFT_NOTE } },
  { purpose: 'reflect_narrative', reply: NARRATIVE },
  ...(withReply ? ([{ purpose: 'variant', reply: { note: VARIANT_NOTE } }] as ScriptEntry[]) : []),
];

const button = (name: string | RegExp) => screen.getByRole('button', { name });

/**
 * Walks an own session on `scenario` from Frame to the end through the real session screen on a scripted provider (a
 * question with what is known and one to find out; point 1 a miss, a worded follow-up, then a credit; point 2 "I'm not
 * sure" three times; point 3 a credit; a draft to a client; the narrative; the reply to the hypothetical, unless
 * `reply` is false) and presses Done for now, which finishes it: the habit records are folded in and the map is kept.
 * Takes the finished session out of the store with its scenario and the habit records, then clears the page. Leaves the
 * session screen's own store (`freshStore`) in place, holding the finished session; the caller starts its own store for
 * what it shows.
 */
export async function walkOwnToTheEnd({ scenario = ownScenario(), reply = true }: { scenario?: Scenario; reply?: boolean } = {}): Promise<FinishedFixture> {
  await freshStore();
  await store.saveScenario(scenario);
  const { user, onExit } = await mount(ownAt('frame', scenario), script(reply));

  await user.type(screen.getByRole('textbox', { name: 'Your question' }), KNOWN_Q);
  await user.type(screen.getByRole('textbox', { name: 'What you know' }), KNOWN_A);
  await user.click(button('Save what I know'));
  await user.type(screen.getByRole('textbox', { name: 'Your question' }), FIND_OUT_Q);
  await user.click(button("I'd need to find out"));
  await waitFor(async () => expect((await saved()).asked).toHaveLength(2));
  await user.click(button("I'm ready"));

  expect(await screen.findByText(PLAN.p1.question)).toBeInTheDocument();
  await send(user, 'We could let them out.');
  expect(await within(await screen.findByRole('region', { name: "The mentor's read" })).findByText('0 of 1 found')).toBeInTheDocument();
  await send(user, HIT1);
  expect(await screen.findByText(ACK1)).toBeInTheDocument();
  await user.click(button('Next'));

  expect(await screen.findByText(PLAN.p2.question)).toBeInTheDocument();
  for (let i = 0; i < 3; i++) await user.click(button("I'm not sure"));
  await user.click(button('Next'));

  expect(await screen.findByText(PLAN.p3.question)).toBeInTheDocument();
  await send(user, HIT3);
  expect(await screen.findByText(ACK3)).toBeInTheDocument();
  await user.click(button('Next'));

  expect(await screen.findByRole('heading', { name: OWN_ADVISE_HEADING })).toBeInTheDocument();
  await user.click(screen.getByRole('radio', { name: 'A client' }));
  await user.type(screen.getByRole('textbox', { name: OWN_DRAFT_LABEL }), DRAFT);
  await user.click(button('Send'));
  expect(await screen.findByText(DRAFT_NOTE)).toBeInTheDocument();
  await user.click(button('Continue'));

  expect(await screen.findByRole('heading', { name: RAISED_HEADING })).toBeInTheDocument();
  await narrativeSettled();
  if (reply) {
    await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
    await user.click(button('Send'));
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
  }
  await user.click(button('Done for now'));
  await waitFor(() => expect(onExit).toHaveBeenCalled());
  const session = await saved();
  expect(session.stage).toBe('done');
  const records = await store.getHabits<HabitRecord>();
  cleanup();
  return { scenario, session, records };
}
