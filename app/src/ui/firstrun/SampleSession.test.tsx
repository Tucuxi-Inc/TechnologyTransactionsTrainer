import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { testContent } from '@/test-content';
import { openStore, type Store } from '@/store/db';
import { reopenCoachMarks } from '@/ui/CoachMark';
import { SAMPLE_PROVIDER_HINT } from '@/ui/copy-batch-9';
import { SAMPLE_STANDING, SampleSession } from './SampleSession';

const scenario = testContent().sampleScenario();
const sc = scenario.sample!;
const HELP = 'Using these is how working with a mentor goes. A point you needed shown stays open to practice again.';

let store: Store;
beforeEach(async () => {
  store = await openStore();
  await store.eraseAll();
});

const helpNames = ['Nudge me', 'Make it smaller', 'Show me'];
function expectChrome() {
  for (const n of helpNames) expect(screen.getByRole('button', { name: n })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Skip' })).toBeInTheDocument();
}

test('opens on the scripted question at the Analyse stage', () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  expect(screen.getByText(scenario.points[sc.point].question)).toBeInTheDocument();
  expect(screen.getByRole('img', { name: /^Stage 2 of 4: Analyze$/ })).toBeInTheDocument();
  for (const a of sc.answers) expect(screen.getByRole('button', { name: a.label })).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
});

test("the sample's opening screen says the provider choice comes after the sample, before the sample starts", async () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  // Before any answer or help: the hint is there, once.
  expect(screen.getAllByText(SAMPLE_PROVIDER_HINT)).toHaveLength(1);
  // Once the sample has started it is not drawn again, and not after the sample either.
  await userEvent.click(screen.getByRole('button', { name: sc.answers[0].label }));
  expect(screen.queryByText(SAMPLE_PROVIDER_HINT)).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
  expect(screen.queryByText(SAMPLE_PROVIDER_HINT)).toBeNull();
});

test('the three help buttons and Skip are present on every step', async () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  expectChrome();
  await userEvent.click(screen.getByRole('button', { name: 'Nudge me' }));
  expect(screen.getByText(sc.nudge)).toBeInTheDocument();
  expectChrome();
  await userEvent.click(screen.getByRole('button', { name: 'Make it smaller' }));
  expect(screen.getByText(sc.smaller.question)).toBeInTheDocument();
  expectChrome();
  await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
  expect(screen.getByText(sc.reveal)).toBeInTheDocument();
  expect(screen.getByText(sc.closing)).toBeInTheDocument();
  expectChrome();
  for (const n of helpNames) expect(screen.getByRole('button', { name: n })).toBeDisabled();
});

test('mentor lines use the voice font and the learner’s answer does not', async () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: sc.answers[0].label }));
  expect(screen.getByText(sc.answers[0].mentor)).toHaveStyle({ fontFamily: 'var(--font-voice)' });
  const log = screen.getByRole('log');
  expect(log.querySelectorAll('p')[1]).toHaveStyle({ fontFamily: 'var(--font-ui)' });
});

test('finishing marks the sample done, then continues', async () => {
  const onDone = vi.fn();
  render(<SampleSession store={store} scenario={scenario} onDone={onDone} />);
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: sc.answers[0].label })); // the hit
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(onDone).toHaveBeenCalledTimes(1);
  expect((await store.getSettings()).sampleDone).toBe(true);
});

test('skipping marks the sample done', async () => {
  const onDone = vi.fn();
  render(<SampleSession store={store} scenario={scenario} onDone={onDone} />);
  await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
  expect(onDone).toHaveBeenCalledTimes(1);
  expect((await store.getSettings()).sampleDone).toBe(true);
});

test('the help coach mark shows once, and "?" brings it back', async () => {
  const first = render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  expect(await screen.findByText(/Stuck\? These three are always here/)).toBeInTheDocument();
  expect(screen.getByText(HELP)).toBeInTheDocument();
  expect(screen.getByText('This line shows where you are in a session: Frame, Analyze, Advise, Reflect.')).toBeInTheDocument();
  for (const b of screen.getAllByRole('button', { name: 'Got it' })) await userEvent.click(b);
  expect(screen.queryByText(/Stuck\?/)).toBeNull();
  await waitFor(async () => expect((await store.getSettings()).coachSeen).toEqual(['sample-help', 'sample-stage']));
  first.unmount();

  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  await store.getSettings();
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByText(/Stuck\?/)).toBeNull();
  expect(screen.queryByText(/This line shows where you are/)).toBeNull();

  await reopenCoachMarks(store, ['sample-help']);
  expect(await screen.findByText(/Stuck\?/)).toBeInTheDocument();
  expect(screen.queryByText(/This line shows where you are/)).toBeNull();
  expect((await store.getSettings()).coachSeen).toEqual(['sample-stage']);
});

test('Escape dismisses a coach mark without trapping focus', async () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  await screen.findByText(/Stuck\?/);
  const answer = screen.getByRole('button', { name: sc.answers[0].label });
  answer.focus();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByText(/Stuck\?/)).toBeNull();
  expect(answer).toHaveFocus();
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(async () => expect((await store.getSettings()).coachSeen).toContain('sample-help'));
});

test('can be completed with the keyboard alone', async () => {
  const onDone = vi.fn();
  render(<SampleSession store={store} scenario={scenario} onDone={onDone} />);
  const hit = screen.getByRole('button', { name: sc.answers[0].label });
  hit.focus();
  await userEvent.keyboard('{Enter}');
  const cont = await screen.findByRole('button', { name: 'Continue' });
  cont.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect((await store.getSettings()).sampleDone).toBe(true);
});

test('a failed save still moves on and warns once', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failing: Store = { ...store, saveSettings: () => Promise.reject(new Error('quota')) };
  const onDone = vi.fn();
  render(<SampleSession store={failing} scenario={scenario} onDone={onDone} />);
  await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

test('shows what the scenario is: the brief, and the colleague with name, role and (simulated)', () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  const context = screen.getByRole('group', { name: 'The scenario' });
  expect(context).toHaveTextContent(scenario.brief);
  expect(context).toHaveTextContent(`${scenario.ask.name}, ${scenario.ask.role}`);
  expect(context).toHaveTextContent('(simulated)');
  expect(context).toHaveTextContent(scenario.ask.text);
  // It sits above the mentor's question.
  const question = screen.getByText(scenario.points[sc.point].question);
  expect(context.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('focus starts on the heading', () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  expect(screen.getByRole('heading', { name: 'A short sample' })).toHaveFocus();
});

test('when the focused help button switches off, focus moves to Continue, never to the page', async () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
  expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus();
});

test('when the focused answer goes away, focus moves to the first answer on offer', async () => {
  render(<SampleSession store={store} scenario={scenario} onDone={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: 'Make it smaller' }));
  // The help button stays usable, so focus stays on it; the learner's next choice is the first offered answer.
  expect(screen.getByRole('button', { name: 'Make it smaller' })).toHaveFocus();
  await userEvent.click(screen.getByRole('button', { name: sc.smaller.answers[0].label }));
  expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus();
});

const card = testContent().habit(scenario.points[sc.point].habit);
const labels = scenario.points[sc.point].notices.map((n) => n.label);

test("the sample shows the read: count, ticks with the button's words, What you got right, then the ladder", async () => {
  render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  const hit = sc.answers.find((a) => a.kind === 'hit')!;
  await userEvent.click(screen.getByRole('button', { name: hit.label }));

  const read = screen.getByRole('region', { name: "The mentor's read" });
  expect(within(read).getByText(`${hit.shows.length} of ${labels.length} found`)).toBeInTheDocument();
  // Each tick quotes the button's own words, whole.
  const rows = within(within(read).getByRole('list', { name: 'What this answer showed' })).getAllByRole('listitem');
  const ticked = rows.filter((r) => r.querySelector('[data-n]'));
  expect(ticked).toHaveLength(hit.shows.length);
  for (const r of ticked) expect(r.querySelector('q')!.textContent).toBe(hit.label);
  // The answer itself is shown marked, through the same path as a real session.
  const mark = document.querySelector('[data-speaker="learner"] mark')!;
  expect(mark.textContent).toBe(hit.label);

  const right = within(read).getByRole('region', { name: 'What you got right' });
  expect(within(right).getByText(hit.mentor)).toHaveStyle({ fontFamily: 'var(--font-voice)' });
  const ladder = within(read).getByRole('list', { name: 'Where this answer sits for this habit' });
  expect(within(ladder).getByText('This answer')).toBeInTheDocument();
  expect(within(read).getByText(hit.why!)).toBeInTheDocument();
  const adds = within(read).getByRole('region', { name: 'What an expert adds' });
  expect(adds).toHaveTextContent(`From the habit card ${card.name}.`);
  // The first minute stays short: no reasoning row.
  expect(within(read).queryByRole('button', { name: 'The reasoning behind this question' })).toBeNull();
  expect(within(read).getByText(SAMPLE_STANDING)).toBeInTheDocument();

  const seq = [rows[0], right, ladder, adds];
  for (let i = 1; i < seq.length; i++) expect(seq[i - 1].compareDocumentPosition(seq[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The read sits above the closing line and Continue.
  expect(read.compareDocumentPosition(screen.getByText(sc.closing)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('an unfound label is absent while the sample point is open', async () => {
  render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  const partial = sc.answers.find((a) => a.kind === 'partial')!;
  await userEvent.click(screen.getByRole('button', { name: partial.label }));
  const read = screen.getByRole('region', { name: "The mentor's read" });
  expect(within(read).getByText(`0 of ${labels.length} found`)).toBeInTheDocument();
  expect(within(read).getByText('Three more things to find')).toBeInTheDocument();
  for (const l of labels) expect(document.body.textContent).not.toContain(l);

  // Once the point closes on a reveal, every label is there, shown to the learner, and nothing is placed.
  await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
  for (const l of labels) expect(within(read).getByText(l)).toBeInTheDocument();
  expect(within(read).getAllByText('Shown to you')).toHaveLength(labels.length);
  expect(within(read).getByText('Not placed. Open to practice again.')).toBeInTheDocument();
  expect(within(read).queryByRole('region', { name: 'What an expert adds' })).toBeNull();
});

test('the sample says its read is scripted, and never that an AI read the answer', async () => {
  const hit = sc.answers.find((a) => a.kind === 'hit')!;
  const partial = sc.answers.find((a) => a.kind === 'partial')!;
  const noAiClaim = () => expect(document.body.textContent).not.toContain("AI mentor's reading");

  // Open, after a partial answer; then closed by a reveal.
  const first = render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: partial.label }));
  expect(within(screen.getByRole('region', { name: "The mentor's read" })).getByText(SAMPLE_STANDING)).toBeInTheDocument();
  noAiClaim();
  await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
  expect(screen.getByText(SAMPLE_STANDING)).toBeInTheDocument();
  noAiClaim();
  first.unmount();

  // Closed by a hit.
  render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: hit.label }));
  expect(screen.getByText(SAMPLE_STANDING)).toBeInTheDocument();
  noAiClaim();
  expect(SAMPLE_STANDING).toBe('This sample is scripted. In a session, the AI mentor reads the answers you type.');
});

test('no card shows before an answer button is chosen, whatever help is asked for', async () => {
  render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  expect(screen.queryByRole('region', { name: "The mentor's read" })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Nudge me' }));
  expect(screen.getByText(sc.nudge)).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: "The mentor's read" })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Make it smaller' }));
  expect(screen.getByText(sc.smaller.question)).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: "The mentor's read" })).toBeNull();
  for (const l of labels) expect(document.body.textContent).not.toContain(l);
  // Closed by Show me with no answer chosen: the reveal and the closing line, and still no card.
  await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
  expect(screen.getByText(sc.reveal)).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: "The mentor's read" })).toBeNull();
});

test('at the smaller step, with the point still open, an unfound label is nowhere in the document', async () => {
  render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  const partial = sc.answers.find((a) => a.kind === 'partial')!;
  const unsure = sc.answers.find((a) => a.kind === 'unsure')!;
  await userEvent.click(screen.getByRole('button', { name: partial.label }));
  await userEvent.click(screen.getByRole('button', { name: unsure.label }));
  expect(screen.getByText(sc.smaller.question)).toBeInTheDocument();
  for (const a of sc.smaller.answers) expect(screen.getByRole('button', { name: a.label })).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: "The mentor's read" })).getByText('Three more things to find')).toBeInTheDocument();
  for (const l of labels) expect(document.body.innerHTML).not.toContain(l);
});

test('the sample announces its read by its count, as a session does: once per answer button, nothing on first paint', async () => {
  render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  const status = () => screen.getByRole('status', { name: "The mentor's read count" });
  expect(status()).toHaveTextContent('');
  // A help button brings no read: nothing is announced.
  await userEvent.click(screen.getByRole('button', { name: 'Nudge me' }));
  expect(status()).toHaveTextContent('');
  const partial = sc.answers.find((a) => a.kind === 'partial')!;
  // From the nudged step a partial answer moves on to the smaller question; its read is announced.
  const heard: string[] = [];
  const watch = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) heard.push(n.textContent ?? '');
  });
  watch.observe(status(), { childList: true, subtree: true });
  await userEvent.click(screen.getByRole('button', { name: partial.label }));
  await waitFor(() => expect(heard).toContain(`0 of ${labels.length} found`));
  // "I'm not sure" at the smaller step is no answer: nothing new is announced.
  const before = heard.length;
  await userEvent.click(screen.getByRole('button', { name: sc.smaller.answers.find((a) => a.kind === 'unsure')!.label }));
  expect(heard).toHaveLength(before);
  watch.disconnect();
});

test('a second read with the same count is announced again in the sample', async () => {
  render(<SampleSession store={store} scenario={scenario} card={card} onDone={() => {}} />);
  const partial = sc.answers.find((a) => a.kind === 'partial')!;
  const status = () => screen.getByRole('status', { name: "The mentor's read count" });
  await userEvent.click(screen.getByRole('button', { name: partial.label }));
  expect(status()).toHaveTextContent(`0 of ${labels.length} found`);
  const heard: string[] = [];
  const watch = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) heard.push(n.textContent ?? '');
  });
  watch.observe(status(), { childList: true, subtree: true });
  await userEvent.click(screen.getByRole('button', { name: partial.label }));
  await waitFor(() => expect(heard).toContain(`0 of ${labels.length} found`));
  watch.disconnect();
});
