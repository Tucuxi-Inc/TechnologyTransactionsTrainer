// The screen where the mentor reads a learner's own text: the waiting line with Cancel, the restatement the
// learner confirms or corrects, and each way a reading can fail. Every provider here is scripted.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { OWN_TOPIC_LINE } from '@/ui/copy-batch-5';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { catalogOf } from '@/content/catalog';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { chainFor, COULD_NOT_READ, THIN_LINE, type ReadReply } from '@/engine/own/read';
import { RECOMMENDATION_NOTE } from '@/legal/provider-notice';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider, StructuredRequest } from '@/provider/types';
import { testContent } from '@/test-content';
import { focusWatch, freshStore } from '@/ui/session/session-test-kit';
import { READ as OWN_READ, asConfirmed } from '@/engine/own/own-test-kit';
import { LOCAL_MODEL_FACT, TIMED_OUT } from '@/ui/failures';
import { loadBundledVocabulary } from './OwnPaste';
import type { Confirmed } from '@/engine/own/confirmed';
import {
  BACK_TO_TEXT, OWN_READING_HEADING, OWN_REPLY_UNCHECKED, OWN_TEXT_HEADING, OWN_UNPLANNABLE, OwnPlanning, OwnRead, READ_AI_LINE, READ_HEADING, READING, STATED_HEADING,
} from './OwnRead';

vi.mock('@/engine/own/read', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/own/read')>();
  return { ...actual, chainFor: vi.fn(actual.chainFor) };
});

const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
// The learner's text, as typed and confirmed through the notice.
const TEXT = asConfirmed(
  'Our customer wants to end the services agreement early because the vendor missed two delivery dates. ' +
    'The sales lead asks whether we can let them out without a fee before the quarter closes.',
);
const REPLY: ReadReply = {
  thin: false,
  title: 'A customer wants out early',
  restated: 'A customer wants to end its services agreement early after missed delivery dates. The sales lead asks about letting them out without a fee.',
  stated: ['The vendor missed two delivery dates.', 'The sales lead wants an answer before the quarter closes.'],
  counsel: [{ word: 'what', question: 'What does the agreement say about ending early?', why: 'It sets what a fee-free exit gives up.' }],
  audience: 'business colleague',
  sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 2 },
  hypothetical: 'The customer has already found a new vendor.',
  cards: [{ id: 'who-else-is-affected', why: 'Others live with an early exit.' }],
};
const read = (reply: unknown): ScriptEntry => ({ purpose: 'read_own', reply });
const HANG = read({ hang: true });
const NONSENSE = read({ nonsense: true });
/** Every string of REPLY the model wrote. */
const modelTexts = [REPLY.title, REPLY.restated, ...REPLY.stated, REPLY.hypothetical, REPLY.counsel[0].question, REPLY.cards[0].why];

function provider(script: ScriptEntry[]) {
  const p = new ScriptedProvider(script);
  const requests: StructuredRequest<unknown>[] = [];
  const as: Provider = {
    id: p.id,
    model: p.model,
    listModels: () => p.listModels(),
    text: (r) => p.text(r),
    structured: (r) => {
      requests.push(r as StructuredRequest<unknown>);
      return p.structured(r);
    },
  };
  return { provider: as, requests };
}

function renderRead(script: ScriptEntry[], text: Confirmed = TEXT, loadVocabulary: () => Promise<Vocabulary> = () => Promise.resolve(V)) {
  const { provider: p, requests } = provider(script);
  const props = { provider: p, catalog: catalogOf(testContent()), text, loadVocabulary, onRight: vi.fn(), onFix: vi.fn(), onCancel: vi.fn() };
  const view = render(<OwnRead {...props} />);
  return { ...props, requests, view, user: userEvent.setup() };
}

test('while the mentor reads, the line is in a status region and Cancel has focus; focus never rests on the page', async () => {
  const { requests } = renderRead([HANG]);
  const watch = focusWatch();
  expect(within(screen.getByRole('status')).getByText(READING)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0].purpose).toBe('read_own');
  watch.stop();
  expect(watch.lost).toEqual([]);
});

test('the restatement is labelled as written by an AI model', async () => {
  const { onRight, onFix, user } = renderRead([read(REPLY)]);
  // From the first commit (Cancel focused) to the reading (its heading focused).
  const watch = focusWatch();
  const heading = await screen.findByRole('heading', { name: READ_HEADING });
  expect(heading).toHaveFocus();
  watch.stop();
  expect(watch.lost).toEqual([]);
  expect(screen.getByText(READ_AI_LINE)).toBeInTheDocument();
  expect(screen.getByText(REPLY.restated)).toBeInTheDocument();
  const facts = screen.getByRole('heading', { name: STATED_HEADING }).nextElementSibling as HTMLElement;
  expect(within(facts).getAllByRole('listitem').map((li) => li.textContent)).toEqual(REPLY.stated);
  // The AI line comes before the model's text.
  expect(screen.getByText(READ_AI_LINE).compareDocumentPosition(screen.getByText(REPLY.restated)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await user.click(screen.getByRole('button', { name: "That's right" }));
  expect(onRight).toHaveBeenCalledTimes(1);
  expect(onRight.mock.calls[0][0]).toMatchObject({ thin: false, restated: REPLY.restated, cards: REPLY.cards });
  // The vocabulary this screen loaded goes on with the reading, so planning never loads it again.
  expect(onRight.mock.calls[0][1]).toBe(V);
  await user.click(screen.getByRole('button', { name: 'Not quite, let me fix it' }));
  expect(onFix).toHaveBeenCalledTimes(1);
});

test('a thin reply makes no plan', async () => {
  const { onFix, onRight, user } = renderRead([read({ ...REPLY, thin: true })]);
  expect(await screen.findByRole('alert')).toHaveTextContent(THIN_LINE);
  const back = screen.getByRole('button', { name: BACK_TO_TEXT });
  expect(back).toHaveFocus();
  for (const t of modelTexts) expect(document.body.textContent).not.toContain(t);
  expect(screen.queryByRole('button', { name: "That's right" })).toBeNull();
  await user.click(back);
  expect(onFix).toHaveBeenCalledTimes(1);
  expect(onRight).not.toHaveBeenCalled();
  expect(chainFor).not.toHaveBeenCalled();
});

test('a text too short to read shows the thin line at once, and nothing is sent', async () => {
  const { requests, onFix, user } = renderRead([read(REPLY)], asConfirmed('A customer wants to change the contract. Not sure what to do. They seem annoyed.'));
  expect(await screen.findByRole('alert')).toHaveTextContent(THIN_LINE);
  expect(screen.getByRole('button', { name: BACK_TO_TEXT })).toHaveFocus();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(requests).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: BACK_TO_TEXT }));
  expect(onFix).toHaveBeenCalledTimes(1);
});

test('the stated facts are headed as the mentor\'s reading, not as the learner\'s text', async () => {
  renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  expect(screen.getByRole('heading', { name: 'What the mentor reads in your text' })).toBeInTheDocument();
  expect(screen.queryByText('What your text states')).toBeNull();
});

test('no recommendation note is shown with an unusable reading, which says so and offers Try again', async () => {
  const { requests, onRight, onCancel, user } = renderRead([NONSENSE, NONSENSE, NONSENSE, read(REPLY)]);
  expect(await screen.findByRole('alert')).toHaveTextContent(COULD_NOT_READ);
  expect(COULD_NOT_READ).toMatch(/choose a different model/);
  expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
  expect(requests).toHaveLength(3);
  const again = screen.getByRole('button', { name: 'Try again' });
  expect(again).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  for (const t of modelTexts) expect(document.body.textContent).not.toContain(t);
  await user.click(again);
  expect(await screen.findByRole('heading', { name: READ_HEADING })).toHaveFocus();
  expect(requests).toHaveLength(4);
  expect(onRight).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();
});

test("a time-out reading the learner's own scenario says it plainly, with no line of fact and no recommendation", async () => {
  renderRead([read({ fail: 'timeout' })]);
  expect(await screen.findByRole('alert')).toHaveTextContent(TIMED_OUT);
  expect(screen.queryByText(LOCAL_MODEL_FACT)).toBeNull();
  expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
});

test('any other failure says what happened in the words for this screen, and offers Try again and Cancel', async () => {
  const { onCancel, user } = renderRead([read({ fail: 'refused' })]);
  expect(await screen.findByRole('alert')).toHaveTextContent('The provider declined to read that. Try again, or cancel and change your text.');
  expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

test('Cancel and leaving the page each abort the reading', async () => {
  const one = renderRead([HANG]);
  await waitFor(() => expect(one.requests).toHaveLength(1));
  await one.user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(one.requests[0].signal?.aborted).toBe(true);
  expect(one.onCancel).toHaveBeenCalledTimes(1);
  one.view.unmount();

  const two = renderRead([HANG]);
  await waitFor(() => expect(two.requests).toHaveLength(1));
  expect(two.requests[0].signal?.aborted).toBe(false);
  two.view.unmount();
  expect(two.requests[0].signal?.aborted).toBe(true);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(two.onRight).not.toHaveBeenCalled();
});

test('when the vocabulary cannot be loaded, no call is made, and the line saying the reply cannot be checked shows with Back to your text (focused) and Cancel, no Try again', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failing = () => Promise.reject(new Error('no chunk'));
  const { requests, onFix, onCancel, user, view } = renderRead([read(REPLY)], TEXT, failing);
  expect(await screen.findByRole('alert')).toHaveTextContent(OWN_REPLY_UNCHECKED);
  expect(document.body.textContent).not.toMatch(/on-device check|nothing can be sent/);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(requests).toHaveLength(0);
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([BACK_TO_TEXT, 'Cancel']);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
  const back = screen.getByRole('button', { name: BACK_TO_TEXT });
  expect(back).toHaveFocus();
  await user.click(back);
  expect(onFix).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);
  view.unmount();

  const two = renderRead([read(REPLY)], TEXT, failing);
  await screen.findByRole('alert');
  await two.user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(two.onCancel).toHaveBeenCalledTimes(1);
  expect(two.onFix).not.toHaveBeenCalled();
  expect(two.requests).toHaveLength(0);
  warn.mockRestore();
});

test('planning on an empty chain shows the plan could not be made from the cards, with no Try again and no call (B6)', async () => {
  const st = await freshStore();
  vi.mocked(chainFor).mockReturnValueOnce([]);
  const scripted = new ScriptedProvider([{ purpose: 'plan_own', reply: { never: true } }]);
  const onCancel = vi.fn();
  render(<OwnPlanning store={st} catalog={catalogOf(testContent())} provider={scripted} text={TEXT} read={OWN_READ} vocabulary={V} onReady={vi.fn()} onCancel={onCancel} />);
  expect(await screen.findByRole('alert')).toHaveTextContent(OWN_UNPLANNABLE);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.queryByText(COULD_NOT_READ)).toBeNull();
  expect(scripted.calls).toEqual([]);
});

// ---- The topic card the reading names (Q1, Task 12) ----

test("a reading that names a topic card says so in the topic line, with the card's name; one that names none shows no such line", async () => {
  const topic = testContent().topics()[0];
  const { requests } = renderRead([read({ ...REPLY, topic: topic.id })]);
  await screen.findByRole('heading', { name: READ_HEADING });
  // The topic list went with the reading; the line is the copy's, in the reading's region.
  expect(requests[0].system).toContain(`- ${topic.id}: `);
  const line = within(screen.getByRole('region', { name: OWN_READING_HEADING })).getByText(OWN_TOPIC_LINE(topic.name));
  expect(line.textContent).toBe(`From the topic card ${topic.name}.`);
  cleanup();

  renderRead([read({ ...REPLY, topic: null })]);
  await screen.findByRole('heading', { name: READ_HEADING });
  expect(screen.queryByText(OWN_TOPIC_LINE(topic.name))).toBeNull();
  expect(document.body.textContent).not.toContain('From the topic card');
});

test("planning loads the reading's topic card with its habit cards, so the session has the card's words", async () => {
  const st = await freshStore();
  const topic = testContent().topics()[0].id;
  const catalog = catalogOf(testContent());
  const load = vi.spyOn(catalog, 'load');
  const scripted = new ScriptedProvider([{ purpose: 'plan_own', reply: { hang: true } }]);
  render(<OwnPlanning store={st} catalog={catalog} provider={scripted} text={TEXT} read={{ ...OWN_READ, topic }} vocabulary={V} onReady={vi.fn()} onCancel={vi.fn()} />);
  await waitFor(() => expect(load).toHaveBeenCalled());
  expect(load.mock.calls[0][0]).toContain(topic);
  expect(load.mock.calls[0][0]).toContain(OWN_READ.cards[0].id);
  cleanup();
  // A reading with no topic loads its habit cards alone, as before.
  const none = catalogOf(testContent());
  const noneLoad = vi.spyOn(none, 'load');
  render(<OwnPlanning store={st} catalog={none} provider={new ScriptedProvider([{ purpose: 'plan_own', reply: { hang: true } }])} text={TEXT} read={OWN_READ} vocabulary={V} onReady={vi.fn()} onCancel={vi.fn()} />);
  await waitFor(() => expect(noneLoad).toHaveBeenCalled());
  expect(noneLoad.mock.calls[0][0]).not.toContain(topic);
});

test('the app’s own loader gives the vocabulary the build made from the cards, the one this screen checks the reply with', async () => {
  const v = await loadBundledVocabulary();
  expect(v.knows('Agreement')).toBe(true);
  expect(v.knows('Brightwell')).toBe(false);
  // loaded once and kept
  expect(await loadBundledVocabulary()).toBe(v);
});

// ---- The learner's text beside the mentor's reading (Task 6) ----

/** The text as sent: leading spaces, line breaks and a trailing newline are the learner's own and are kept. */
const SENT = asConfirmed(`  ${TEXT.replace('. ', '.\n\n')}\n`);
/** The sentence the learner's text holds that no other view may show. */
const TEXT_BIT = 'the vendor missed two delivery dates';
const textBox = () => screen.getByRole('region', { name: OWN_TEXT_HEADING });
const readingRegion = () => screen.getByRole('region', { name: OWN_READING_HEADING });
const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

test("the learner's text is on the reading screen exactly as it was sent", async () => {
  const { requests } = renderRead([read(REPLY)], SENT);
  await screen.findByRole('heading', { name: READ_HEADING });
  expect(requests).toHaveLength(1);
  // The very string the reading call took is the one drawn: character for character, the request's text slot.
  expect(requests[0].user).toBe(`SCENARIO\n${SENT}`);
  expect(textBox().textContent).toBe(SENT);
  expect(textBox().textContent).toBe(requests[0].user.slice('SCENARIO\n'.length));
});

test('line breaks in the text are kept, and markup in it is shown as characters', async () => {
  const markup = asConfirmed(`${TEXT}\n<b>Bold</b> <img src=x onerror="alert(1)"> &amp; done`);
  renderRead([read(REPLY)], markup);
  await screen.findByRole('heading', { name: READ_HEADING });
  const box = textBox();
  expect(box.textContent).toBe(markup);
  expect(box.querySelector('b, img')).toBeNull();
  expect(box.children).toHaveLength(0);
  expect(box.style.whiteSpace).toBe('pre-wrap');
});

test("the text comes before the reading in the page's order", async () => {
  renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([READ_HEADING, OWN_TEXT_HEADING, OWN_READING_HEADING, STATED_HEADING]);
  expect(follows(textBox(), readingRegion())).toBe(true);
  expect(follows(readingRegion(), screen.getByRole('button', { name: "That's right" }))).toBe(true);
  expect(follows(readingRegion(), screen.getByRole('button', { name: 'Not quite, let me fix it' }))).toBe(true);
});

test('each of the two is a region named by its own heading, the AI line is the reading\'s and not the text\'s, and the page heading still takes focus', async () => {
  renderRead([read(REPLY)]);
  const page = await screen.findByRole('heading', { name: READ_HEADING });
  expect(page).toHaveFocus();
  // Exactly one thing carries each name: the scroll box on the text's side, the section on the reading's.
  expect(screen.getAllByRole('region', { name: OWN_TEXT_HEADING })).toHaveLength(1);
  expect(screen.getAllByRole('region', { name: OWN_READING_HEADING })).toHaveLength(1);
  expect(screen.queryByRole('group', { name: OWN_TEXT_HEADING })).toBeNull();
  const own = screen.getByRole('region', { name: OWN_TEXT_HEADING });
  const mentor = readingRegion();
  expect(own).not.toBe(mentor);
  expect(own).toHaveAttribute('tabindex', '0');
  expect(follows(screen.getByRole('heading', { name: OWN_TEXT_HEADING }), own)).toBe(true);
  expect(mentor).toContainElement(screen.getByRole('heading', { name: OWN_READING_HEADING }));
  const ai = screen.getByText(READ_AI_LINE);
  expect(mentor).toContainElement(ai);
  expect(own).not.toContainElement(ai);
  // Directly under the reading's heading.
  expect(screen.getByRole('heading', { name: OWN_READING_HEADING }).nextElementSibling).toBe(ai);
  expect(mentor).toContainElement(screen.getByText(REPLY.restated));
  expect(mentor).toContainElement(screen.getByRole('heading', { name: STATED_HEADING }));
  expect(own).not.toContainElement(screen.getByText(REPLY.restated));
});

test("the text's box can be reached with Tab, is named by its heading and shows the focus ring", async () => {
  const { user } = renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  const box = textBox();
  expect(box).toHaveAttribute('tabindex', '0');
  expect(box).toHaveAccessibleName(OWN_TEXT_HEADING);
  expect(box.className).toContain('focus-visible:outline-2');
  await user.tab();
  expect(box).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: "That's right" })).toHaveFocus();
});

test('the two buttons do what they did, with the text and the reading on the screen', async () => {
  const { onRight, onFix, user } = renderRead([read(REPLY)], SENT);
  await screen.findByRole('heading', { name: READ_HEADING });
  await user.click(screen.getByRole('button', { name: 'Not quite, let me fix it' }));
  expect(onFix).toHaveBeenCalledTimes(1);
  expect(onRight).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: "That's right" }));
  expect(onRight).toHaveBeenCalledTimes(1);
  expect(onRight.mock.calls[0][0]).toMatchObject({ thin: false, restated: REPLY.restated });
});

test("the reading, thin, check-failed and failed views show none of the learner's text", async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const none = () => {
    expect(document.body.textContent).not.toContain(TEXT_BIT);
    expect(screen.queryByRole('heading', { name: OWN_TEXT_HEADING })).toBeNull();
    expect(screen.queryByRole('region', { name: OWN_TEXT_HEADING })).toBeNull();
  };
  const waiting = renderRead([HANG]);
  expect(screen.getByText(READING)).toBeInTheDocument();
  none();
  waiting.view.unmount();
  const thin = renderRead([read({ ...REPLY, thin: true })]);
  await screen.findByRole('button', { name: BACK_TO_TEXT });
  none();
  thin.view.unmount();
  const check = renderRead([read(REPLY)], TEXT, () => Promise.reject(new Error('no chunk')));
  await screen.findByText(OWN_REPLY_UNCHECKED);
  none();
  check.view.unmount();
  renderRead([read({ fail: 'refused' }), read({ fail: 'refused' })]);
  await screen.findByRole('button', { name: 'Try again' });
  none();
  warn.mockRestore();
});

test("no sentence is new on the screen but the two headings: the read view's text is the known constants, the reading and the text", async () => {
  const { view } = renderRead([read(REPLY)], SENT);
  await screen.findByRole('heading', { name: READ_HEADING });
  expect(view.container.textContent).toBe(
    [
      READ_HEADING,
      OWN_TEXT_HEADING, SENT,
      OWN_READING_HEADING, READ_AI_LINE, REPLY.restated, STATED_HEADING, ...REPLY.stated,
      "That's right", 'Not quite, let me fix it',
    ].join(''),
  );
  expect(OWN_TEXT_HEADING).toBe('Your text, as sent');
  expect(OWN_READING_HEADING).toBe("The mentor's reading");
  expect(view.container.querySelector('[title], [aria-description]')).toBeNull();
});

// ---- The cue that there is more text below the box (a fade the page draws; jsdom has no layout, so sizes are stubbed) ----

const cue = () => document.querySelector('[data-cue="more-below"]');
const dims = { scrollHeight: 0, clientHeight: 0 };
let resized: (() => void) | null = null;
const protoDescriptors = {
  scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
  clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
};
function stubLayout(scrollHeight: number, clientHeight: number) {
  dims.scrollHeight = scrollHeight;
  dims.clientHeight = clientHeight;
  Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get: () => dims.scrollHeight });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => dims.clientHeight });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resized = cb;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
}
afterEach(() => {
  for (const k of ['scrollHeight', 'clientHeight'] as const) {
    const d = protoDescriptors[k];
    if (d) Object.defineProperty(Element.prototype, k, d);
  }
  vi.unstubAllGlobals();
  resized = null;
});
const scrollTo = (top: number) => {
  const box = textBox();
  Object.defineProperty(box, 'scrollTop', { configurable: true, writable: true, value: top });
  fireEvent.scroll(box);
};

test('the cue is shown on arrival when there is more text below the box, and is decoration with no words', async () => {
  stubLayout(1500, 300);
  renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  const c = cue()!;
  expect(c).not.toBeNull();
  expect(c).toHaveAttribute('aria-hidden', 'true');
  expect(c.textContent).toBe('');
  expect(c.getAttribute('title')).toBeNull();
  expect(c.closest('[aria-live]')).toBeNull();
  expect(c).toHaveStyle({ pointerEvents: 'none' });
  // Not inside the box's own text, so it is never read as part of the learner's text.
  expect(textBox()).not.toContainElement(c as HTMLElement);
  expect(textBox().textContent).toBe(TEXT);
});

test('the cue is gone when the end is reached, back when scrolled up, and a pixel of rounding is allowed', async () => {
  stubLayout(1500, 300);
  renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  scrollTo(600);
  expect(cue()).not.toBeNull();
  scrollTo(1199);
  expect(cue()).toBeNull();
  scrollTo(1200);
  expect(cue()).toBeNull();
  scrollTo(0);
  expect(cue()).not.toBeNull();
});

test('no cue when the text fits the box', async () => {
  stubLayout(300, 300);
  renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  expect(cue()).toBeNull();
  scrollTo(0);
  expect(cue()).toBeNull();
});

test('the cue follows a resize: text that reflows to need more room shows it, and to fit hides it', async () => {
  stubLayout(300, 300);
  renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  expect(cue()).toBeNull();
  expect(resized).not.toBeNull();
  act(() => {
    dims.scrollHeight = 1500;
    resized!();
  });
  expect(cue()).not.toBeNull();
  act(() => {
    dims.scrollHeight = 300;
    resized!();
  });
  expect(cue()).toBeNull();
});

test('the cue has no transition or animation of its own, and no title', async () => {
  stubLayout(1500, 300);
  renderRead([read(REPLY)]);
  await screen.findByRole('heading', { name: READ_HEADING });
  const c = cue() as HTMLElement;
  expect(c.className).not.toMatch(/transition|animate/);
  expect(c.style.transition).toBe('');
  expect(c.style.animation).toBe('');
});
