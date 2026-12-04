// The view of a finished session on the learner's own scenario, drawn from what was stored and nothing else: every
// section as stored, nothing to edit or send, no request and no provider, nothing written, and the cases the build
// before it left behind (a card gone, nothing written for a section, placeholders in the text, a placement on a point).
import 'fake-indexeddb/auto';
import { REPLAY_LINK } from '@/ui/copy-batch-5';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { criterionOf, ownScenario, PLACEHOLDER_TEXT, withOwn } from '@/engine/own/own-test-kit';
import { namesRung, OWN_LINE } from '@/engine/own/stages';
import { readBackRows } from '@/engine/readback';
import type { SessionState } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { freshStore, store } from '@/ui/session/session-test-kit';
import { standingLine } from '@/ui/session/ReflectStage';
import { DELETE_FAILED_LINE, DELETE_OWN_LINE } from './DeleteOwn';
import {
  COUNSEL_HEADING, FIND_OUT_HEADING, HYPOTHETICAL_HEADING, HYPOTHETICAL_LABEL, MOVED_HEADING, NO_FIND_OUT, NO_RAISED, OWN_DRAFT_LABEL, OWN_READING_HEADING,
  OWN_TEXT_HEADING, RAISED_HEADING, READ_BACK_HEADING, STATED_HEADING, TO_FIND_OUT, WHAT_YOU_KNOW,
} from './finished-copy';
import { CARDS_CHANGED, FINISHED_LINE, NO_ADVICE, NO_REPLY, OPEN_OWN, OwnFinished } from './OwnFinished';
import {
  ACK1, ACK3, DRAFT, DRAFT_NOTE, FIND_OUT_Q, KNOWN_A, KNOWN_Q, NARRATIVE, REPLY, VARIANT_NOTE, walkOwnToTheEnd, type FinishedFixture,
} from './finished-test-kit';

let walked: FinishedFixture;
let walkedNoReply: FinishedFixture;

beforeAll(async () => {
  walked = await walkOwnToTheEnd();
  walkedNoReply = await walkOwnToTheEnd({ reply: false });
}, 120_000);

beforeEach(async () => {
  await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

/** Puts a finished session in a fresh store, as the app would have kept it. */
async function keep(f: FinishedFixture, over: { scenario?: Scenario; session?: SessionState } = {}) {
  const scenario = over.scenario ?? f.scenario;
  const session = over.session ?? f.session;
  await store.saveScenario(scenario);
  await store.saveSession(session);
  await store.saveHabits(f.records);
  return { scenario, session };
}

async function show(f: FinishedFixture, over: { scenario?: Scenario; session?: SessionState; content?: Content | null } = {}) {
  const { scenario, session } = await keep(f, over);
  const content = over.content === undefined ? withOwn(scenario) : over.content;
  const onBack = vi.fn();
  const onDeleted = vi.fn();
  const view = render(<OwnFinished scenario={scenario} session={session} content={content} records={f.records} onBack={onBack} onDeleted={onDeleted} store={store} />);
  return { onBack, onDeleted, view, user: userEvent.setup(), scenario, session, content };
}

/** Every row of every table the store holds (the export), and the development records, with the time of the export left out. */
async function rows() {
  const { exportedAt: _at, ...all } = await store.exportAll();
  return { ...all, dev: await store.devRecords('') };
}

const region = (name: string) => screen.getByRole('region', { name });
const pageText = () => document.body.textContent ?? '';
const readButtons = () => screen.queryAllByRole('button', { name: /^Show the read for / });
// The only buttons: the show and hide toggles (a point's read, and the reasoning inside it), Back to Home, and Delete with its two answers.
const ALLOWED = /^((Show|Hide) the read for .+|The reasoning behind this question(Show|Hide)|Back to Home|Delete|Delete this scenario|Keep it)$/;

test('the five lines are the plan\'s words, exactly', () => {
  expect(OPEN_OWN).toBe('Open');
  expect(FINISHED_LINE).toBe('Finished session, shown as it ended. Nothing here is sent.');
  expect(NO_REPLY).toBe('You wrote no reply to the hypothetical this time.');
  expect(NO_ADVICE).toBe('You wrote no advice this time.');
  expect(CARDS_CHANGED).toBe("The cards this session used have since changed, so the expert's reasoning is not shown here.");
});

test('everything the session ended with is on the page, as stored', async () => {
  const { scenario, session, content, user } = await show(walked);
  const own = scenario.own!;
  // The title, the line that says what the screen is, and the line that says a model wrote the mentor's parts.
  expect(screen.getByRole('heading', { name: `Scenario: ${scenario.title}` })).toBeInTheDocument();
  expect(screen.getByText(FINISHED_LINE)).toBeInTheDocument();
  expect(screen.getByText(OWN_LINE)).toBeInTheDocument();
  // The learner's text, then the mentor's restatement and its facts.
  expect(region(OWN_TEXT_HEADING)).toHaveTextContent(own.text);
  expect(region(OWN_READING_HEADING)).toHaveTextContent(own.restated);
  const stated = within(region(STATED_HEADING)).getAllByRole('listitem');
  expect(stated.map((li) => li.textContent)).toEqual(own.stated);
  // The questions raised: what they know, or that they would need to find out.
  const raised = within(region(RAISED_HEADING)).getAllByRole('listitem');
  expect(raised.map((li) => li.textContent)).toEqual([`${KNOWN_Q}${WHAT_YOU_KNOW}: ${KNOWN_A}`, `${FIND_OUT_Q}${TO_FIND_OUT}`]);
  // The find-out list.
  expect(within(region(FIND_OUT_HEADING)).getAllByRole('listitem').map((li) => li.textContent)).toEqual([FIND_OUT_Q]);
  // The experienced counsel's questions, each with its why.
  const counsel = within(region(COUNSEL_HEADING)).getAllByRole('listitem');
  expect(counsel).toHaveLength(own.counsel.length);
  own.counsel.forEach((c, i) => {
    expect(counsel[i]).toHaveTextContent(c.question);
    expect(counsel[i]).toHaveTextContent(c.why);
  });
  // The advice as written, then the mentor's notes on it.
  const advice = region(OWN_DRAFT_LABEL);
  expect(advice).toHaveTextContent(DRAFT);
  expect(advice).toHaveTextContent(DRAFT_NOTE);
  expect(advice.textContent!.indexOf(DRAFT)).toBeLessThan(advice.textContent!.indexOf(DRAFT_NOTE));
  // The hypothetical, the learner's reply, the mentor's note on it.
  const hyp = region(HYPOTHETICAL_HEADING);
  expect(hyp).toHaveTextContent(own.hypothetical);
  const reply = within(hyp).getByRole('region', { name: HYPOTHETICAL_LABEL });
  expect(reply).toHaveTextContent(REPLY);
  expect(reply).toHaveTextContent(VARIANT_NOTE);
  // The read-back: its narrative, its table, the read under each row.
  expect(screen.getByRole('log', { name: 'The mentor on this session' })).toHaveTextContent(NARRATIVE);
  const table = screen.getByRole('table', { name: 'Your session, read back' });
  const expected = readBackRows(session, content!);
  expect(within(table).getAllByRole('row').slice(1)).toHaveLength(expected.length);
  for (const r of expected) expect(table).toHaveTextContent(r.habit);
  expect(readButtons()).toHaveLength(expected.length);
  for (const b of readButtons()) await user.click(b);
  for (const r of expected) {
    const read = screen.getByRole('region', { name: `The mentor's read for ${r.habit}` });
    expect(read).toBeInTheDocument();
  }
  // A credited point shows the acknowledgement stored for it and the card's own reasoning.
  expect(screen.getAllByRole('region', { name: 'Where it showed' }).length).toBeGreaterThan(0);
  expect(pageText()).toContain(ACK1);
  expect(pageText()).toContain(ACK3);
  expect(pageText()).toContain(criterionOf(0, scenario).reasoning);
  expect(pageText()).toContain(criterionOf(2, scenario).reasoning);
  // What moved on the map, from the snapshot the session kept.
  const moved = within(screen.getByRole('list', { name: 'What moved on your map' })).getAllByRole('listitem');
  expect(moved).toHaveLength(session.map!.length);
  // The standing line on feedback, and the way out.
  expect(screen.getByText(standingLine(content!))).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back to Home' })).toBeInTheDocument();
});

test.each([
  ['the cards present', undefined, [READ_BACK_HEADING, MOVED_HEADING]],
  ['the cards gone', null, [READ_BACK_HEADING]],
] as const)('the headings are in order and each section is reachable by its heading: %s', async (_name, content, tail) => {
  const { scenario } = await show(walked, content === null ? { content: null } : {});
  const names = screen.getAllByRole('heading').map((h) => h.textContent);
  expect(names).toEqual([
    `Scenario: ${scenario.title}`,
    OWN_TEXT_HEADING,
    OWN_READING_HEADING,
    STATED_HEADING,
    RAISED_HEADING,
    FIND_OUT_HEADING,
    COUNSEL_HEADING,
    OWN_DRAFT_LABEL,
    HYPOTHETICAL_HEADING,
    HYPOTHETICAL_LABEL,
    ...tail,
  ]);
  // Each heading names the region that holds what it heads.
  const own = scenario.own!;
  const holds: [string, string][] = [
    [OWN_TEXT_HEADING, own.text],
    [OWN_READING_HEADING, own.restated],
    [STATED_HEADING, own.stated[0]],
    [RAISED_HEADING, KNOWN_Q],
    [FIND_OUT_HEADING, FIND_OUT_Q],
    [COUNSEL_HEADING, own.counsel[0].question],
    [OWN_DRAFT_LABEL, DRAFT],
    [HYPOTHETICAL_HEADING, own.hypothetical],
    [HYPOTHETICAL_LABEL, REPLY],
  ];
  for (const [heading, text] of holds) expect(region(heading), heading).toHaveTextContent(text);
  // The session's focus rule: focus rests on the title, never on nothing.
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: `Scenario: ${scenario.title}` }));
});

test('the text is the stored text, character for character, and so are the mentor\'s restatement and each of its facts, each from its stored value and never recomputed', async () => {
  const base = ownScenario();
  const text = '  Line one,  with  two spaces.\n\n\tTabbed line two.  \nLast line.  ';
  const own = { ...base.own!, text, restated: 'STORED RESTATEMENT, unlike any reading.', stated: ['STORED FACT A.', 'STORED FACT B.'] };
  const scenario: Scenario = { ...base, own };
  await show(walked, { scenario });
  const box = document.querySelector('[data-own-text]')!;
  expect(box.textContent).toBe(text);
  expect(region(OWN_READING_HEADING)).toHaveTextContent(own.restated);
  expect(within(region(STATED_HEADING)).getAllByRole('listitem').map((li) => li.textContent)).toEqual(own.stated);
});

// Every state the view has: all written, no reply, no advice, and the cards gone.
const STATES: [string, () => Promise<Awaited<ReturnType<typeof show>>>][] = [
  ['everything written', () => show(walked)],
  ['no reply to the hypothetical', () => show(walkedNoReply)],
  ['no advice', () => show(walked, { session: { ...walked.session, draft: null, notes: [] } })],
  ['the cards gone', () => show(walked, { content: null })],
];

test.each(STATES)('nothing on the view can be edited or sent: %s', async (_name, open) => {
  const { user } = await open();
  const check = () => {
    expect(screen.queryAllByRole('textbox')).toEqual([]);
    expect(document.querySelectorAll('textarea, input, select, form, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')).toHaveLength(0);
    for (const b of screen.getAllByRole('button')) expect(b.getAttribute('aria-label') ?? b.textContent, 'a button that is not a toggle, Back to Home or Delete').toMatch(ALLOWED);
  };
  check();
  for (const b of readButtons()) await user.click(b);
  check();
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  check();
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(expect.arrayContaining(['Delete this scenario', 'Keep it', 'Back to Home']));
});

test('opening, reading every "The read" and leaving make no request and call no provider', async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  // Whatever provider anything could build or be handed: the scripted provider's methods, on the class and on an instance.
  const calls = (['listModels', 'structured', 'text'] as const).map((m) => vi.spyOn(ScriptedProvider.prototype, m));
  const handed = new ScriptedProvider([]);
  const instance = (['listModels', 'structured', 'text'] as const).map((m) => vi.spyOn(handed, m));
  try {
    const { user, onBack } = await show(walked);
    for (const b of readButtons()) await user.click(b);
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of [...calls, ...instance]) expect(spy).not.toHaveBeenCalled();
    expect(handed.calls).toEqual([]);
  } finally {
    for (const spy of [...calls, ...instance]) spy.mockRestore();
  }
});

test('no provider reaches the view: its props hold none, and its modules import none', () => {
  type Props = Parameters<typeof OwnFinished>[0];
  expectTypeOf<keyof Props>().toEqualTypeOf<'scenario' | 'session' | 'content' | 'records' | 'onBack' | 'onDeleted' | 'store' | 'backLabel' | 'onReplay' | 'onOpenHabit'>();
  // No prop's type is one a provider could be passed as.
  expectTypeOf<Extract<Props[keyof Props], Provider>>().toBeNever();
  expectTypeOf<Provider>().not.toExtend<Props[keyof Props]>();
  // And what it imports, followed all the way down, holds no code that sends or starts a session.
  // Two modules are not followed, each named for the coordinator's ruling (see the report): the read-back's own component
  // and the session's shared parts. Both reach forbidden code (parts: engine/own/plan -> ... -> provider/retry, and
  // ui/failures -> provider/current; ReadBack: engine/readback -> engine/own/read, engine/prompts). Anything else the view
  // adds is followed, and the set of modules not followed is pinned, so a new one cannot hide behind them.
  const reached = valueGraph('ui/own/OwnFinished.tsx', NOT_FOLLOWED);
  expect(reached.notFollowed.sort()).toEqual([...NOT_FOLLOWED].sort());
  expect(reached.chains.filter((c) => FORBIDDEN.test(c[c.length - 1])).map((c) => c.join(' -> '))).toEqual([]);
  expect(reached.dynamic, 'a dynamic import() in the view\'s graph').toEqual([]);
  expect(reached.unresolved, 'an import the walk could not follow').toEqual([]);
  expect(reached.chains.length).toBeGreaterThan(5);
  // The one provider module it may reach reaches nothing else of the app's.
  expect(valueGraph('provider/reply-text.ts').chains.map((c) => c[c.length - 1])).toEqual(['provider/reply-text.ts']);
});

const SRC_DIR = resolve(__dirname, '..', '..');
/** Where a provider lives, the live session and its start (createSession is in useSession), the engine's own sends and its reading of the text. */
// One provider module is allowed, and pinned, as on FinishedSession's guard (Task 8): provider/reply-text.ts, the text rules a reply
// is tidied by, reached through M54's copy-batch-5 and its re-export of the picker's reasons (picker -> look-alike -> generate-shape).
// It sends nothing and imports no other provider code at run time; the test above holds it to that.
const FORBIDDEN = /^(provider\/(?!reply-text\.ts$)|ui\/session\/useSession|ui\/session\/SessionView|engine\/reflect|engine\/own\/read|engine\/advise)/;

/**
 * The modules a file reaches by VALUE imports (relative and `@/`), each with the chain that reaches it. `import type` and
 * `export type` lines, and an import whose every name is `type`, do not count; a dynamic `import(` is listed.
 */
// Two pinned exceptions (the coordinator's ruling): the walk does not follow them, and the run-time tests above (the props, the
// fetch spy and the spies on every provider method, in every state) are what cover them.
const NOT_FOLLOWED = [
  // The read-back's own component. ReadBack.tsx -> engine/readback.ts -> engine/own/read.ts, engine/own/stages.ts, engine/prompts.ts
  // (readBackRows and the narrative's helpers live beside tellSession).
  'ui/session/ReadBack.tsx',
  // The session's presentational parts (MentorLine, LearnerBubble, scenarioLine). parts.tsx -> engine/own/plan.ts -> engine/followup.ts ->
  // engine/own/read.ts -> engine/generate.ts -> provider/retry.ts (for OWN_LINE); parts.tsx -> ui/failures.ts -> provider/current.ts ->
  // provider/anthropic.ts and provider/ollama.ts (for COULD_NOT_ASSESS).
  'ui/session/parts.tsx',
];

function valueGraph(start: string, stopAt: string[] = []) {
  const notFollowed: string[] = [];
  const seen = new Map<string, string[]>();
  const dynamic: string[] = [];
  const unresolved: string[] = [];
  const resolveFrom = (from: string, spec: string): string | null => {
    const base = spec.startsWith('@/') ? resolve(SRC_DIR, spec.slice(2)) : resolve(SRC_DIR, from, '..', spec);
    for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
      try {
        if (statSync(base + ext).isFile()) return relative(SRC_DIR, base + ext);
      } catch {
        // try the next form
      }
    }
    return null;
  };
  const visit = (file: string, chain: string[]) => {
    if (seen.has(file)) return;
    seen.set(file, [...chain, file]);
    if (stopAt.includes(file)) {
      notFollowed.push(file);
      return;
    }
    const src = readFileSync(resolve(SRC_DIR, file), 'utf8');
    if (/\bimport\s*\(/.test(src)) dynamic.push(file);
    const specs: string[] = [];
    for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]/gms)) {
      if (m[2]) continue;
      const braced = m[3].match(/\{([^}]*)\}/);
      const outside = m[3].replace(/\{[^}]*\}/, '').replace(/[,\s]/g, '');
      // Only names marked `type` inside the braces, and no default or namespace import: nothing is imported at run time.
      if (braced && outside === '' && braced[1].split(',').every((n) => n.trim() === '' || /^type\s/.test(n.trim()))) continue;
      specs.push(m[4]);
    }
    for (const m of src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) specs.push(m[1]);
    for (const spec of specs) {
      if (!spec.startsWith('.') && !spec.startsWith('@/')) continue;
      if (/\.(css|json|svg)$/.test(spec)) continue;
      const next = resolveFrom(file, spec);
      if (next === null) unresolved.push(`${file}: ${spec}`);
      else visit(next, seen.get(file)!);
    }
  };
  visit(start, []);
  return { chains: [...seen.values()], dynamic, unresolved, notFollowed };
}

test('opening and leaving write nothing to the store', async () => {
  const f = walked;
  await keep(f);
  const before = await rows();
  // The same, taken with the page open: read every row, ask to delete and keep it, then leave.
  const onBack = vi.fn();
  render(<OwnFinished scenario={f.scenario} session={f.session} content={withOwn(f.scenario)} records={f.records} onBack={onBack} onDeleted={vi.fn()} store={store} />);
  const user = userEvent.setup();
  for (const b of readButtons()) await user.click(b);
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  await user.click(screen.getByRole('button', { name: 'Keep it' }));
  await user.click(screen.getByRole('button', { name: 'Back to Home' }));
  expect(await rows()).toEqual(before);
  expect(before.sessions).toHaveLength(1);
  expect(before.scenarios).toHaveLength(1);
  expect(before.habits.length).toBeGreaterThan(0);
});

test('no rung, no ladder and no level is on the page', async () => {
  const { user } = await show(walked);
  for (const b of readButtons()) await user.click(b);
  const text = pageText();
  expect(text).not.toMatch(/\b(Novice|Competent|Expert)\b/);
  expect(text).not.toMatch(/ladder|rung|Not placed|\blevel\b/i);
  expect(namesRung(text)).toBe(false);
  expect(screen.queryByRole('columnheader', { name: 'This answer' })).toBeNull();
  expect(document.querySelector('[aria-label*="adder" i], [aria-current]')).toBeNull();
});

// A session stored before the rule on rungs: the mentor's stored lines (a turn, the acknowledgement, the narrative, a note on
// the advice, the note on the reply) each hold one sentence that places the answer at a rung beside one that does not, and one
// turn is only such a sentence. The learner's own words hold none (see `learnerNamesRung` for the other fixture).
const R1 = 'Your answer reads as Competent.';
const R2 = 'It sits at the Novice end.';
const ONLY = 'This answer is placed at Expert.';
const KEPT_TURN = 'What would the teams who stay need from you first?';
function rungy(session: SessionState): SessionState {
  const [first, ...rest] = session.points;
  const turns = first.turns.map((t) => (t.kind === 'acknowledge' ? { ...t, text: `${t.text} ${R1}` } : t));
  return {
    ...session,
    narrative: `${NARRATIVE} ${R1}`,
    notes: [`${DRAFT_NOTE} ${R2}`, ...session.notes.slice(1)],
    variantNote: `${R1} ${VARIANT_NOTE}`,
    points: [
      { ...first, turns: [...turns, { role: 'mentor', text: `${KEPT_TURN} ${R2}`, kind: 'nudge' }, { role: 'mentor', text: ONLY, kind: 'nudge' }] },
      ...rest,
    ],
  };
}
/** The learner's words, stored with a rung's name in them. */
const MINE = 'My own view is that this reads as Competent to me.';
function learnerNamesRung(session: SessionState): SessionState {
  const [first, ...rest] = session.points;
  return {
    ...session,
    draft: `${DRAFT} ${MINE}`,
    variantReply: `${REPLY} ${MINE}`,
    points: [{ ...first, turns: first.turns.map((t) => (t.role === 'learner' ? { ...t, text: `${t.text} ${MINE}` } : t)) }, ...rest],
  };
}
const mentorLines = () => [...document.querySelectorAll('[data-speaker="mentor"]')].map((e) => e.textContent ?? '');
const BOTH_STATES: [string, (f: FinishedFixture, s: SessionState) => Promise<Awaited<ReturnType<typeof show>>>][] = [
  ['the cards present', (f, session) => show(f, { session })],
  ['the cards gone', (f, session) => show(f, { session, content: null })],
];

test.each(BOTH_STATES)("a stored mentor's line that names a rung is shown without that sentence, in both states: %s", async (_name, open) => {
  const session = rungy(walked.session);
  const { user } = await open(walked, session);
  for (const b of readButtons()) await user.click(b);
  const page = pageText();
  for (const sentence of [R1, R2, ONLY]) expect(page, sentence).not.toContain(sentence);
  // What stood beside each cut sentence is shown, whole.
  // The read-back draws the narrative and the acknowledgement; the turns themselves are drawn only where the cards are gone.
  for (const kept of [NARRATIVE, DRAFT_NOTE, VARIANT_NOTE, ACK1]) expect(mentorLines(), kept).toContain(kept);
  if (_name === 'the cards gone') expect(mentorLines()).toContain(KEPT_TURN);
  // No line the mentor wrote names a rung.
  for (const line of mentorLines()) expect(namesRung(line), line).toBe(false);
});

test.each(BOTH_STATES)('a line that is only such a sentence is not shown: %s', async (_name, open) => {
  const session = rungy(walked.session);
  const { user } = await open(walked, { ...session, variantNote: ONLY, notes: [ONLY] });
  for (const b of readButtons()) await user.click(b);
  expect(pageText()).not.toContain(ONLY);
  // Not shown at all: no empty mentor line stands where it was, and no note's place is left.
  for (const line of mentorLines()) expect(line.trim(), 'an empty mentor line').not.toBe('');
  const reply = screen.getByRole('region', { name: HYPOTHETICAL_LABEL });
  expect(within(reply).queryAllByText((_, el) => el?.getAttribute('data-speaker') === 'mentor')).toEqual([]);
  expect(within(region(OWN_DRAFT_LABEL)).queryAllByText((_, el) => el?.getAttribute('data-speaker') === 'mentor')).toEqual([]);
});

test.each(BOTH_STATES)("the learner's own words are shown whole even where they name a rung: %s", async (_name, open) => {
  const session = learnerNamesRung(rungy(walked.session));
  await open(walked, session);
  expect(region(OWN_DRAFT_LABEL)).toHaveTextContent(`${DRAFT} ${MINE}`);
  expect(region(HYPOTHETICAL_LABEL)).toHaveTextContent(`${REPLY} ${MINE}`);
  const learner = [...document.querySelectorAll('[data-speaker="learner"]')].map((e) => e.textContent);
  expect(learner).toContain(`${DRAFT} ${MINE}`);
  expect(learner).toContain(`${REPLY} ${MINE}`);
  // The same words in the stored turn of the point, where the page draws the turns.
  if (_name === 'the cards gone') expect(learner).toContain(`${session.points[0].turns.find((t) => t.role === 'learner')!.text}`);
});

test.each(BOTH_STATES)('no rung, no ladder and no level is on the page, on a session whose mentor lines named one: %s', async (_name, open) => {
  const { user } = await open(walked, rungy(walked.session));
  for (const b of readButtons()) await user.click(b);
  const text = pageText();
  expect(text).not.toMatch(/\b(Novice|Competent|Expert)\b/);
  expect(text).not.toMatch(/ladder|rung|Not placed|\blevel\b/i);
  expect(namesRung(text)).toBe(false);
});

test.each([
  ['the cards present', undefined, null],
  ['the cards gone', null, null],
  ['the cards present, stored with no narrative field', undefined, 'absent'],
  ['the cards gone, stored with no narrative field', null, 'absent'],
] as const)('a narrative of which nothing survives is not shown, and no heading stands in its place: a finished own session, %s', async (_name, content, stored) => {
  const { narrative: _kept, ...without } = walked.session;
  const none = stored === 'absent' ? (without as SessionState) : { ...walked.session, narrative: null };
  await show(walked, { session: none, ...(content === null ? { content: null } : {}) });
  expect(screen.queryByRole('log', { name: 'The mentor on this session' })).toBeNull();
  expect(screen.queryByText(NARRATIVE)).toBeNull();
  // The read-back's own heading is there and heads its table (or the points as said), as it did.
  expect(screen.getByRole('heading', { name: READ_BACK_HEADING })).toBeInTheDocument();
  if (content === undefined) expect(screen.getByRole('table', { name: 'Your session, read back' })).toBeInTheDocument();
});

test('with no reply to the hypothetical the line is shown and no box', async () => {
  const { session } = await show(walkedNoReply);
  expect(session.variantReply).toBeNull();
  const hyp = region(HYPOTHETICAL_HEADING);
  expect(within(hyp).getByText(NO_REPLY)).toBeInTheDocument();
  expect(within(hyp).queryByRole('region', { name: HYPOTHETICAL_LABEL })).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: /^(Send|Try again|Move on)$/ })).toBeNull();
  // The mentor's note is not made up either.
  expect(pageText()).not.toContain(VARIANT_NOTE);
});

test('with no advice the line is shown', async () => {
  const session: SessionState = { ...walked.session, draft: null, notes: [] };
  await show(walked, { session });
  const advice = region(OWN_DRAFT_LABEL);
  expect(within(advice).getByText(NO_ADVICE)).toBeInTheDocument();
  expect(advice).not.toHaveTextContent(DRAFT);
  expect(pageText()).not.toContain(DRAFT_NOTE);
  expect(screen.queryByRole('textbox')).toBeNull();
  // And with advice, the line is not there.
});

test('with advice and a reply, neither "nothing written" line is there', async () => {
  await show(walked);
  expect(screen.queryByText(NO_ADVICE)).toBeNull();
  expect(screen.queryByText(NO_REPLY)).toBeNull();
  expect(screen.queryByText(CARDS_CHANGED)).toBeNull();
});

test('with nothing raised and nothing to find out, the lines the session already has say so', async () => {
  const session: SessionState = { ...walked.session, asked: [] };
  await show(walked, { session });
  expect(within(region(RAISED_HEADING)).getByText(NO_RAISED)).toBeInTheDocument();
  expect(within(region(FIND_OUT_HEADING)).getByText(NO_FIND_OUT)).toBeInTheDocument();
});

test('when a card is gone the stored parts are shown, the reasoning is replaced by the one line, and the session is not marked', async () => {
  const { scenario, session } = await keep(walked);
  const snapshot = await rows();
  render(<OwnFinished scenario={scenario} session={session} content={null} records={walked.records} onBack={vi.fn()} onDeleted={vi.fn()} store={store} />);
  const own = scenario.own!;
  // Every stored part of the learner's and the mentor's is there.
  expect(region(OWN_TEXT_HEADING)).toHaveTextContent(own.text);
  expect(region(OWN_READING_HEADING)).toHaveTextContent(own.restated);
  expect(region(RAISED_HEADING)).toHaveTextContent(KNOWN_Q);
  expect(region(COUNSEL_HEADING)).toHaveTextContent(own.counsel[0].question);
  expect(region(OWN_DRAFT_LABEL)).toHaveTextContent(DRAFT);
  expect(region(OWN_DRAFT_LABEL)).toHaveTextContent(DRAFT_NOTE);
  expect(region(HYPOTHETICAL_LABEL)).toHaveTextContent(REPLY);
  expect(region(HYPOTHETICAL_LABEL)).toHaveTextContent(VARIANT_NOTE);
  expect(screen.getByText(NARRATIVE)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: READ_BACK_HEADING })).toBeInTheDocument();
  // The reasoning is not drawn: the one line stands in its place, once.
  expect(screen.getAllByText(CARDS_CHANGED)).toHaveLength(1);
  expect(screen.queryByRole('table', { name: READ_BACK_HEADING })).toBeNull();
  expect(readButtons()).toEqual([]);
  // Each point as it was said, from the stored turns: the question, the learner's answers, the mentor's lines (the
  // follow-up, the acknowledgement) and the reveal, each character for character, in the stored order, by who said it.
  const kinds = new Set(session.points.flatMap((p) => p.turns.map((t) => t.kind)));
  for (const k of ['question', 'acknowledge', 'reveal'] as const) expect(kinds, `the fixture has a ${k} turn`).toContain(k);
  expect(session.points.some((p) => p.turns.some((t) => t.role === 'learner'))).toBe(true);
  const spoken = [...document.querySelectorAll('[data-speaker]')].map((e) => [e.getAttribute('data-speaker'), e.textContent] as const);
  const stored = session.points.flatMap((p) => p.turns.map((t) => [t.role, t.text] as const));
  let at = -1;
  for (const [who, text] of stored) {
    const i = spoken.findIndex(([w, t], k) => k > at && w === who && t === text);
    expect(i, `${who}: ${text}`).toBeGreaterThan(at);
    at = i;
  }
  // The map and the habits' names need the cards: neither is shown, and no id stands in for a name.
  expect(screen.queryByRole('list', { name: MOVED_HEADING })).toBeNull();
  expect(screen.queryByRole('heading', { name: MOVED_HEADING })).toBeNull();
  for (const p of scenario.points) expect(pageText()).not.toContain(p.habit);
  expect(namesRung(pageText())).toBe(false);
  expect(pageText()).not.toContain(criterionOf(0, scenario).reasoning);
  expect(screen.queryByRole('textbox')).toBeNull();
  // Nothing was written and the session was not marked as one that cannot open.
  expect(await rows()).toEqual(snapshot);
  expect((await store.getSession<SessionState>(session.id))!.cannotOpen).toBeUndefined();
  expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back to Home' })).toBeInTheDocument();
});

test('a scenario stored with placeholders and a placement opens and reads', async () => {
  const base = walked.scenario;
  const scenario: Scenario = { ...base, own: { ...base.own!, text: PLACEHOLDER_TEXT } };
  const session: SessionState = {
    ...walked.session,
    points: walked.session.points.map((p) => (p.read ? { ...p, read: { ...p.read, placement: 'expert' as const } } : p)),
  };
  expect(session.points.some((p) => p.read?.placement === 'expert')).toBe(true);
  const { user } = await show(walked, { scenario, session });
  expect(document.querySelector('[data-own-text]')!.textContent).toBe(PLACEHOLDER_TEXT);
  expect(PLACEHOLDER_TEXT).toMatch(/Company A|\[amount\]/);
  for (const b of readButtons()) await user.click(b);
  expect(pageText()).not.toMatch(/\b(Novice|Competent|Expert)\b/);
  expect(pageText()).not.toMatch(/ladder|Not placed/i);
  expect(screen.getByRole('table', { name: 'Your session, read back' })).toBeInTheDocument();
});

describe('Delete', () => {
  test('asks with its reviewed line, and Keep it changes nothing', async () => {
    const { user, onDeleted } = await show(walked);
    const before = await rows();
    expect(before.sessions).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const keepIt = screen.getByRole('button', { name: 'Keep it' });
    expect(screen.getByText(DELETE_OWN_LINE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete this scenario' })).toHaveAccessibleDescription(DELETE_OWN_LINE);
    expect(keepIt).toHaveAccessibleDescription(DELETE_OWN_LINE);
    expect(document.activeElement).toBe(keepIt);
    await user.click(keepIt);
    expect(screen.queryByText(DELETE_OWN_LINE)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete' }));
    expect(await rows()).toEqual(before);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  test('Escape keeps it', async () => {
    const { user } = await show(walked);
    const before = await rows();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByText(DELETE_OWN_LINE)).toBeNull();
    expect(await rows()).toEqual(before);
  });

  test('Delete this scenario removes the scenario and its sessions, and calls onDeleted', async () => {
    const { user, onDeleted, scenario, session } = await show(walked);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete this scenario' }));
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(await store.getScenario(scenario.id)).toBeUndefined();
    expect(await store.getSession(session.id)).toBeUndefined();
  });

  test('a delete that fails says so, removes nothing and does not call onDeleted', async () => {
    const { user, onDeleted, scenario } = await show(walked);
    vi.spyOn(store, 'deleteScenario').mockRejectedValueOnce(new Error('locked'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete this scenario' }));
    expect(await screen.findByText(DELETE_FAILED_LINE)).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(await store.getScenario(scenario.id)).toBeDefined();
  });
});

test('M54 is drawn only when the replay is given, and opens it; the moved names open the map only when told how', async () => {
  const { view, user } = await show(walked);
  expect(screen.queryByRole('button', { name: REPLAY_LINK })).toBeNull();
  const moved = screen.queryByRole('list', { name: MOVED_HEADING });
  if (moved) expect(within(moved).queryAllByRole('button')).toEqual([]);
  view.unmount();
  const onReplay = vi.fn();
  const onOpenHabit = vi.fn();
  render(
    <OwnFinished scenario={walked.scenario} session={walked.session} content={withOwn(walked.scenario)} records={walked.records} onBack={vi.fn()} onDeleted={vi.fn()} store={store} onReplay={onReplay} onOpenHabit={onOpenHabit} />,
  );
  await user.click(screen.getByRole('button', { name: REPLAY_LINK }));
  expect(onReplay).toHaveBeenCalledTimes(1);
  const list = screen.getByRole('list', { name: MOVED_HEADING });
  const first = within(list).getAllByRole('button')[0];
  await user.click(first);
  expect(onOpenHabit).toHaveBeenCalledTimes(1);
  expect(withOwn(walked.scenario).habit(onOpenHabit.mock.calls[0][0]).name).toBe(first.textContent);
});
