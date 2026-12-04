// Test support for the session screen's tests, imported by tests only (SessionView.test.tsx and
// SessionView.generated.test.tsx): the frozen Friday signature scenario, sessions built with the engine at the
// start of a stage, mounting the screen on a scripted provider, and a whole guided session driven through it.
// Nothing the app ships imports it.
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor, within } from '@testing-library/react';
import type { Content } from '@/content/load';
import { catalogOf } from '@/content/catalog';
import { testContent } from '@/test-content';
import { habitAtWork, openPoint, nextPoint, pressHelp } from '@/engine/analyse';
import { toReflect } from '@/engine/advise';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import type { Level } from '@/content/schema';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { SessionView } from './SessionView';
import userEvent from '@testing-library/user-event';

export const content = testContent();
export const s = content.scenario('friday-signature');
export const card = (i: number) => content.habit(s.points[i].habit);
export const crit = (i: number) => card(i).criteria.find((c) => c.id === s.points[i].target)!;
export const COULD_NOT = 'The mentor could not assess that answer. Try again, or move on.';
export const STANDING = "Feedback here is written by an AI model working from an expert's reviewed habits. It is not legal advice.";
export const STANDING_DRAFT =
  'Feedback here is written by an AI model working from draft teaching material that has not yet been reviewed by an expert. It is not legal advice.';
export const REFLECT_HEADING = 'What you asked, and what mattered here';
export const READ_BACK = 'Your session, read back';
export const routeTable = () => screen.getByRole('table', { name: REFLECT_HEADING });
export const movedList = () => screen.getByRole('list', { name: 'What moved on your map' });
export const moved = () => within(movedList()).getAllByRole('listitem').map((li) => li.textContent);
export const HELP = ['Nudge me', 'Make it smaller', 'Show me'];

/**
 * A text matcher for a line shown whole: the paragraph whose text is exactly `text`, even where a glossed term inside it
 * is its own element (Gloss.tsx). The meaning of a term sits beside it hidden, so it is left out of what is compared.
 */
export const whole = (text: string) => (_: string, el: Element | null): boolean => el?.tagName === 'P' && lineText(el) === text;

/** An element's text without the meanings of its glossed terms. */
export function lineText(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('[role="tooltip"]').forEach((t) => t.remove());
  return copy.textContent ?? '';
}

export const firstWords = (text: string, n: number) => text.trim().split(/\s+/).slice(0, n).join(' ');
/** The scripted reading of `said`: each specific shown is quoted from the learner's own words, as the app checks. */
export const read = (shows: boolean[], said: string, touched: string[] = [], placement = 'expert'): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: shows.map((v) => ({ shown: v, quote: v ? firstWords(said, 4) : '' })), gap: shows[0] ? 'none' : 'missing_idea', touched, placement },
});
export const HIT = [true, false, false];
/** A credited answer that also shows the yes-if point's pressed notice (a stated number), so no press follows. */
export const HIT_WITH_NUMBER = [true, true, false];
export const MISS = [false, false, false];
export const ack = (text: string): ScriptEntry => ({ purpose: 'acknowledge', reply: text });
/** What the learner reads of a crediting acknowledgement at point `i`: the model's words, then the device's sentence naming the card. */
export const shown = (modelText: string, i: number): string => `${modelText} ${habitAtWork(card(i).name)}`;
export const unusable: ScriptEntry = { purpose: 'read_answer', reply: { nonsense: true } };

/** The store every helper here saves to and reads from: a fresh one per test, from freshStore. */
export let store: Store;
/** A new, empty browser store, which every helper here then uses. Call it in beforeEach (and mid-test for a second browser). */
export async function freshStore(): Promise<Store> {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  return store;
}

/** A session saved at the start of a stage, built with the engine. */
export function at(stage: 'frame' | 'analyse' | 'advise' | 'reflect', level: Level = 'guided', id = 'sess'): SessionState {
  let st = startSession(s, level, 1, id);
  if (stage === 'frame') return st;
  st = openPoint(toAnalyse(st, 2), content, 3);
  if (stage === 'analyse') return st;
  for (let i = 0; i < s.points.length; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
  if (stage === 'advise') return st;
  return toReflect({ ...st, draft: 'Hi Dana.', notes: ['A note on the draft.'] }, 6);
}

export async function mount(state: SessionState, script: ScriptEntry[] = [], provider?: Provider, c: Content = content) {
  await store.saveSession(state);
  const p = provider ?? new ScriptedProvider(script);
  const onExit = vi.fn();
  const view = render(<SessionView store={store} catalog={catalogOf(c)} provider={p} sessionId={state.id} onExit={onExit} />);
  await screen.findByRole('button', { name: 'Done for now' });
  // The stage heading takes focus in an effect that can run just after the screen first appears;
  // a test that acts before it lands has its focus (and its typing) taken by the heading.
  await waitFor(() => expect(document.activeElement).toHaveAttribute('data-stage-heading'));
  // Reflect asks for its narrative as it opens; a scripted one settles before the test acts.
  if (state.stage === 'reflect' && state.narrative === undefined && p instanceof ScriptedProvider) await narrativeSettled(state.id);
  return { provider: p as ScriptedProvider, onExit, view, user: userEvent.setup({ delay: null }) };
}

/** The Reflect narrative call has been answered (or failed) and the stage is usable again. */
export async function narrativeSettled(id = 'sess') {
  await waitFor(async () => expect((await store.getSession<SessionState>(id))?.narrative).not.toBeUndefined());
  await waitFor(() => expect(screen.queryByText('The mentor is reading…')).toBeNull());
}

/**
 * Watches focus from now on: after every change to the page, notes whether focus rests on nothing (the page body,
 * or an element no longer on the page). `lost` lists the page's text at each such moment; `stop` ends the watch.
 */
export function focusWatch() {
  const lost: string[] = [];
  const look = () => {
    const a = document.activeElement;
    if (!a || a === document.body || !a.isConnected) lost.push((document.body.textContent ?? '').slice(0, 120));
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  look();
  return { lost, stop: () => observer.disconnect() };
}

export const saved = async (id = 'sess') => (await store.getSession<SessionState>(id))!;
export const answerBox = () => screen.getByRole('textbox', { name: 'Your answer' });
/** The mentor's lines as read: a glossed term's meaning, hidden beside it until asked for, is not part of the line. */
export const mentorTexts = () => [...document.querySelectorAll('[data-speaker="mentor"]')].map(lineText);

export function expectHelpButtons(enabled: boolean) {
  for (const name of HELP) {
    const b = screen.getByRole('button', { name });
    if (enabled) expect(b).toBeEnabled();
    else expect(b).toBeDisabled();
  }
}

export async function send(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(answerBox(), text);
  await user.click(screen.getByRole('button', { name: 'Send' }));
}

export const ACKS = [
  'You named support and finance: the people who live with this term after the sale.',
  'You offered a higher, stated cap for breaches: a yes Dana can carry to Northwind.',
];
export const NOTE = 'Your reply gives Dana a condition she can take to Northwind today.';
export const VARIANT = 'With patient records the exposure changes, so the higher cap needs more care.';
export const NARRATIVE = 'Your answers were strongest on who lives with the deal after signing. Why the date matters stays open.';

/**
 * Drives a whole guided session through the screens, collecting every mentor line it shows. `state` is
 * the session to start from (Friday signature at Frame by default; a written copy of it runs the same
 * way), and `onScreen` runs on every screen the drive passes.
 */
export async function driveFullSession(state: SessionState = at('frame'), onScreen: () => void = () => {}) {
  const script: ScriptEntry[] = [
    read(HIT, 'Support takes the first call and finance pays.', ['who-else-is-affected']),
    ack(ACKS[0]),
    read(MISS, 'We could just say no.'),
    read(HIT_WITH_NUMBER, 'Yes, if the breach cap is a stated, higher number.', ['offer-a-yes-if']),
    ack(ACKS[1]),
    { purpose: 'draft_note', reply: { note: NOTE } },
    { purpose: 'variant', reply: { note: VARIANT } },
  ];
  const { user, onExit, provider } = await mount(state, script);
  const seen: string[] = [];
  const collect = () => {
    seen.push(...mentorTexts());
    onScreen();
  };

  // Frame: three suggestions at Guided, then the cap.
  expect(screen.getByText('3 questions left')).toBeInTheDocument();
  for (const q of ['Who else is affected if we agree?', 'What data do we hold for them?', 'Why Friday?']) {
    await user.click(screen.getByRole('button', { name: new RegExp(q.replace('?', '\\?')) }));
  }
  expect(screen.getByText(s.facts.find((f) => f.id === 'f-what')!.text)).toBeInTheDocument();
  expect(screen.getByText('0 questions left')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /How big is this deal\?/ })).toBeDisabled();
  collect();
  await user.click(screen.getByRole('button', { name: "I'm ready" }));

  // Point 1: an unaided hit.
  expect(await screen.findByText(s.points[0].question)).toBeInTheDocument();
  await send(user, 'Support takes the first call and finance pays.');
  expect(await screen.findByText(shown(ACKS[0], 0))).toBeInTheDocument();
  expect(within(screen.getByRole('list', { name: 'This session' })).getByText('Who else is affected')).toBeInTheDocument();
  collect();
  await user.click(screen.getByRole('button', { name: 'Next' }));

  // Point 2: not sure, three times: nudge, smaller question, reveal.
  expect(await screen.findByText(s.points[1].question)).toBeInTheDocument();
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: "I'm not sure" }));
  expect(screen.getByText(crit(1).nudge)).toBeInTheDocument();
  expect(screen.getByText(crit(1).smaller_steps[0])).toBeInTheDocument();
  expect(screen.getByText(s.points[1].reveal, { exact: false })).toBeInTheDocument();
  collect();
  await user.click(screen.getByRole('button', { name: 'Next' }));

  // Point 3: a miss, a nudge, then a hit.
  expect(await screen.findByText(s.points[2].question)).toBeInTheDocument();
  await send(user, 'We could just say no.');
  expect(await screen.findByText(crit(2).nudge)).toBeInTheDocument();
  await send(user, 'Yes, if the breach cap is a stated, higher number.');
  expect(await screen.findByText(shown(ACKS[1], 2))).toBeInTheDocument();
  collect();
  await user.click(screen.getByRole('button', { name: 'Next' }));

  // Advise.
  expect(await screen.findByText('Write back to Dana. Five sentences or fewer.')).toBeInTheDocument();
  await user.type(screen.getByRole('textbox', { name: 'Your reply to Dana' }), 'Short answer: yes, if the breach cap is a stated sum.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(NOTE)).toBeInTheDocument();
  collect();
  await user.click(screen.getByRole('button', { name: 'Continue' }));

  // Reflect.
  expect(await screen.findByRole('table', { name: REFLECT_HEADING })).toBeInTheDocument();
  await narrativeSettled(state.id);
  onScreen();
  await user.type(screen.getByRole('textbox', { name: 'Your answer to the changed fact' }), 'No. Patient records change the risk.');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(VARIANT)).toBeInTheDocument();
  collect();
  return { user, onExit, provider, seen };
}
