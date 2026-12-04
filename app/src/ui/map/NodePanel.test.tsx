// A place's panel on the habit map: a habit's compact card, its general moves, its topics, the learner's evidence and the
// teach-back offer; a topic's compact card and the habits and topics it names; and the whole card on request. Every card here
// is a stub made in the test, or the frozen test content (for the real catalog's fetches): no real card id or card words.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CardLoadError, type Catalog } from '@/content/catalog';
import { sampleCardIds } from '@/content/compact';
import { layoutMap, type MapLayout } from '@/content/map-layout';
import { sourceLine } from '@/content/provenance';
import { ScenarioSchema, type Card, type Provenance, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { ENDING_TEXT, RUNG_NAME } from '@/engine/ladder';
import type { Evidence, HabitRecord, HabitState, TeachBack } from '@/engine/progress';
import { pageCatalog } from '@/content/fixtures/page-catalog';
import type { Store } from '@/store/db';
import { rawTestContent } from '@/test-content';
import {
  CARD_CHECK_QUESTIONS,
  CARD_EXAMPLES,
  CARD_KEY_IDEAS,
  CARD_PITFALLS,
  CARD_TERMS,
  CARD_USUAL_POSITIONS,
  CARD_WHAT_IT_IS,
  CARD_WHAT_TO_ASK,
  CARD_WHAT_TO_LOOK_FOR,
  CARD_WHEN_NOT_TO,
  CARD_WHEN_TO_USE,
  CARD_WHY_BUSINESS_CARES,
  CARD_WRONG_TURNS,
  EVIDENCE_OWN,
  EVIDENCE_SCENARIO_GONE,
  NOT_MET_YET,
  PANEL_ADDS,
  PANEL_BUILDS_ON,
  PANEL_CLOSE,
  PANEL_EVIDENCE,
  PANEL_NO_EVIDENCE,
  PANEL_READ_CARD,
  PANEL_TOPIC_CARDS,
  TEACH_NOT_YET_OPEN,
  TEACH_OFFER,
  TOPIC_NO_PROGRESS,
  TOPIC_PANEL_HABITS,
  TOPIC_PANEL_RELATED,
} from '@/ui/copy-batch-5';
import { NOTHING_CREDITED, PART_IN_YOUR_WORDS, TAUGHT_BACK_ROW, TEACH_PART_ANSWER_NAME } from '@/ui/copy-batch-9';
import { CARDS_FAILED } from '@/ui/failures';
import { STATE_NAME } from '@/ui/state-names';
import { SCENARIO_UNREADABLE } from '@/ui/copy-batch-7';
import { formatDay } from '@/ui/dates';
import { NodePanel } from './NodePanel';
import { WholeCard } from './WholeCard';

// ---- Stub cards: whole bodies, laid out by the build's own function -------------------------------------------------------
const SOURCE_SKILL = 'stub-source-skill-never-shown';
const prov = (origin: Provenance['origin']): Provenance => ({ origin, reviewed: true, source_skill: SOURCE_SKILL });
const habitCard = (id: string, name: string, layer: 'expert' | 'universal', tier: 1 | 2 | 3, moves: string[] = []) =>
  ({
    id, kind: 'habit', name, layer, tier, depth: 'teaching',
    one_line: `The one line of ${id}`,
    tags: [],
    when_to_use: [`First use of ${id}`, `Second use of ${id}`],
    when_not: [`Not for ${id}`],
    key_ideas: [`Idea one of ${id}`, `Idea two of ${id}`],
    misconceptions: [`Wrong turn of ${id}`],
    criteria: [{ id: `${id}-c1`, statement: `Look for ${id}`, nudge: 'n', smaller_steps: ['s'], reasoning: 'r' }],
    question_stems: { who: ['Who?'] },
    pitfalls: [{ sign: `Sign of ${id}`, remedy: `remedy of ${id}` }],
    levels: { novice: `Novice reads of ${id}`, competent: `Competent reads of ${id}`, expert: `Expert reads of ${id}` },
    examples: [`Example of ${id}`],
    links: { comes_after: [], works_with: [], general_moves: moves.map((card) => ({ card, adds: `What ${id} adds to ${card}`, reviewed: true })) },
    provenance: prov('expert_work'),
  }) as Card;
const topicCard = (id: string, name: string, names: string[]) =>
  ({
    id, kind: 'topic', name,
    what_it_is: `What ${id} is`,
    why_business_cares: `Why ${id} matters`,
    usual_positions: [`Position one of ${id}`, `Position two of ${id}`],
    what_to_ask: [`Ask one of ${id}`, `Ask two of ${id}`],
    pitfalls: [{ sign: `Topic sign of ${id}`, remedy: `topic remedy of ${id}` }],
    check_questions: [`Check of ${id}`],
    glossary: [{ term: `Term of ${id}`, meaning: `meaning of ${id}` }],
    links: { works_with: names },
    provenance: { ...prov('research'), model_additions: true },
  }) as Card;
const CARDS: Card[] = [
  habitCard('stub-e1', 'Stub expert habit', 'expert', 1, ['stub-u1', 'stub-u2']),
  habitCard('stub-u1', 'Stub general one', 'universal', 1),
  habitCard('stub-u2', 'Stub general two', 'universal', 2),
  topicCard('stub-t1', 'Stub terms', ['stub-e1', 'stub-u1', 'stub-t2']),
  topicCard('stub-t2', 'Stub other terms', ['stub-e1']),
];
const LAYOUT: MapLayout = layoutMap(CARDS);
const byId = new Map(CARDS.map((c) => [c.id, c]));
const card = (id: string) => byId.get(id)!;

/** An own scenario that parses: one notice per point, no press, no suggestions or facts, its own block. */
function ownScenario(id: string, title: string): Scenario {
  const w = writtenScenario(id);
  return ScenarioSchema.parse({
    ...w,
    title,
    source: 'own',
    generator_model: undefined,
    suggestions: [],
    facts: [],
    points: w.points.map((p) => ({ ...p, notices: [p.notices[0]] })),
    own: {
      text: 'A stub text of my own.',
      restated: 'A stub text, restated.',
      stated: ['A stub fact.'],
      counsel: [{ word: 'who', question: 'Who carries it?', why: 'It shows who lives with it.' }],
      hypothetical: 'Suppose a stub.',
    },
  });
}
const BUNDLED = new Map([['stub-s1', { id: 'stub-s1', title: 'Stub bundled scenario' } as Scenario]]);
const OWN_TITLE = 'A stub text I wrote';
const FAILING_TITLE = 'A stub scenario its cards have moved on from';

/** A catalog over the stub cards, as the panel reads it: compact entries with no fetch, and a load the test watches and breaks. */
function stubCatalog(opts: { offline?: boolean } = {}) {
  const loads: string[][] = [];
  const catalog = {
    name: (id: string) => byId.get(id)?.name ?? null,
    provenance: (id: string) => byId.get(id)?.provenance ?? null,
    summary: (id: string) => {
      const c = byId.get(id);
      return c?.kind === 'habit' ? { one_line: c.one_line, when_to_use: c.when_to_use[0] } : null;
    },
    topics: () => CARDS.flatMap((c) => (c.kind === 'topic' ? [{ id: c.id, name: c.name, what_it_is: c.what_it_is, what_to_ask: [...c.what_to_ask], links: { works_with: [...c.links.works_with] } }] : [])),
    scenario: (id: string) => {
      const s = BUNDLED.get(id);
      if (!s) throw new Error(`No scenario with id ${id}`);
      return s;
    },
    // The checks the index can run: a stored scenario under 'stub-failing' no longer passes them (its cards changed).
    check: (s: Scenario) => (s.id === 'stub-failing' ? ['point 1 names a criterion its card no longer has'] : []),
    load: async (ids: string[]) => {
      loads.push(ids);
      if (opts.offline) throw new CardLoadError(ids, 'fetch', 'offline');
      return { card: (id: string) => byId.get(id)! };
    },
  } as unknown as Catalog;
  return { catalog, loads };
}
/**
 * A store that holds one own scenario and one written scenario that the catalog's checks refuse ('stub-failing'), has lost
 * 'stub-gone', and cannot read 'stub-unreadable'.
 */
function stubStore() {
  const own = ownScenario('stub-own', OWN_TITLE);
  const failing = { ...writtenScenario('stub-failing'), title: FAILING_TITLE };
  return {
    getScenario: vi.fn(async (id: string) => {
      if (id === 'stub-unreadable') throw new Error('the store could not be read');
      if (id === 'stub-broken') return { id, title: 'A record that is not a scenario' };
      return id === 'stub-own' ? own : id === 'stub-failing' ? failing : undefined;
    }),
  } as unknown as Store;
}

const DAY = 24 * 60 * 60 * 1000;
const ev = (sessionId: string, scenarioId: string, at: number, outcome: Evidence['outcome'], quote: string): Evidence => ({
  sessionId, scenarioId, at, outcome, help: [], quote,
});

type Props = Parameters<typeof NodePanel>[0];
function panel(props: Partial<Props> & { id: string }) {
  const { catalog } = stubCatalog();
  const handlers = { onClose: vi.fn(), onGoTo: vi.fn(), onTeachBack: vi.fn(), onOpenSession: vi.fn() };
  const node = (props.layout ?? LAYOUT).nodes.find((n) => n.id === props.id)!;
  const all: Props = { kind: node.kind, layout: LAYOUT, catalog, store: stubStore(), records: [], ...handlers, ...props };
  const view = render(<NodePanel {...all} />);
  return { ...handlers, ...all, user: userEvent.setup({ delay: null }), ...view };
}
const dialog = () => screen.getByRole('dialog');
const listUnder = (heading: string) => screen.getByRole('list', { name: heading });
const ENDINGS = Object.values(ENDING_TEXT);
/** Focus an element as a test step, through an async act (HabitMap.test.tsx's pattern): React's pending work is drained first. */
const focusOn = (el: Element) =>
  act(async () => {
    (el as HTMLElement).focus();
  });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ---- Evidence ------------------------------------------------------------------------------------------------------------

test('the panel lists each piece of evidence with its date, scenario title and quote, newest first', async () => {
  const record: HabitRecord = {
    habit: 'stub-e1',
    state: 'practised',
    evidence: [
      ev('sess-1', 'stub-s1', 10 * DAY, 'unaided', 'My first words'),
      ev('sess-3', 'stub-own', 30 * DAY, 'with_help', 'My third words'),
      ev('sess-2', 'stub-s1', 20 * DAY, null, 'My second words'),
    ],
  };
  const { onOpenSession, user } = panel({ id: 'stub-e1', records: [record] });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
  const rows = within(list).getAllByRole('listitem');
  // Newest first: the third session, then the second, then the first.
  expect(rows[0]).toHaveTextContent(formatDay(30 * DAY));
  expect(rows[0]).toHaveTextContent(EVIDENCE_OWN(OWN_TITLE));
  expect(rows[0]).toHaveTextContent(ENDING_TEXT.with_help);
  expect(rows[0].querySelector('q')).toHaveTextContent('My third words');
  expect(rows[1]).toHaveTextContent(formatDay(20 * DAY));
  expect(rows[1]).toHaveTextContent('Stub bundled scenario');
  expect(rows[1].querySelector('q')).toHaveTextContent('My second words');
  // A touch with no outcome shows no outcome words: none is invented.
  for (const e of ENDINGS) expect(rows[1].textContent).not.toContain(e);
  expect(rows[2]).toHaveTextContent(formatDay(10 * DAY));
  expect(rows[2]).toHaveTextContent('Stub bundled scenario');
  expect(rows[2]).toHaveTextContent(ENDING_TEXT.unaided);
  expect(rows[2].querySelector('q')).toHaveTextContent('My first words');
  expect(rows[2].textContent).not.toContain(EVIDENCE_OWN('Stub bundled scenario'));
  expect(formatDay(30 * DAY)).not.toBe(formatDay(10 * DAY));
  // A row opens its session.
  await user.click(within(rows[0]).getByRole('button'));
  expect(onOpenSession).toHaveBeenCalledWith('sess-3');
});

test('without a way to open a session, an evidence row is plain text', async () => {
  const record: HabitRecord = { habit: 'stub-e1', state: 'met', evidence: [ev('sess-1', 'stub-s1', DAY, 'shown', 'Some words')] };
  panel({ id: 'stub-e1', records: [record], onOpenSession: undefined });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getByRole('listitem')).toHaveTextContent('Stub bundled scenario'));
  expect(within(list).queryByRole('button')).toBeNull();
});

test('a habit with a record and no evidence, or none at all, says it has none yet', async () => {
  panel({ id: 'stub-u1', records: [] });
  expect(await screen.findByText(PANEL_NO_EVIDENCE)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: PANEL_EVIDENCE })).toBeInTheDocument();
});

test('evidence on a deleted or unloadable scenario shows its fallback and the rest of the panel', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const record: HabitRecord = {
    habit: 'stub-e1',
    state: 'repeated',
    evidence: [
      ev('sess-1', 'stub-gone', 1 * DAY, 'unaided', 'Words on a deleted one'),
      ev('sess-2', 'stub-unreadable', 2 * DAY, 'with_help', 'Words on an unreadable one'),
      ev('sess-3', 'stub-s1', 3 * DAY, 'unaided', 'Words on a bundled one'),
      ev('sess-4', 'stub-failing', 4 * DAY, 'unaided', 'Words on one that fails its checks'),
      ev('sess-0', 'stub-broken', 0.5 * DAY, 'unaided', 'Words on a record that does not parse'),
    ],
  };
  panel({ id: 'stub-e1', records: [record] });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent('Stub bundled scenario'));
  const rows = within(list).getAllByRole('listitem');
  expect(rows).toHaveLength(5);
  // A record is stored but does not parse as a scenario: M85, never M24 (nothing was deleted), and never its stored title.
  expect(rows[4]).toHaveTextContent(SCENARIO_UNREADABLE);
  expect(rows[4].textContent).not.toContain(EVIDENCE_SCENARIO_GONE);
  expect(rows[4].textContent).not.toContain('A record that is not a scenario');
  expect(rows[4].querySelector('q')).toHaveTextContent('Words on a record that does not parse');
  // Stored, but no longer passing the checks: its own title, never M24 or M85.
  expect(rows[0]).toHaveTextContent(FAILING_TITLE);
  expect(rows[0].textContent).not.toContain(EVIDENCE_SCENARIO_GONE);
  expect(rows[0].textContent).not.toContain(SCENARIO_UNREADABLE);
  // The store's read rejected: M85, not M24.
  expect(rows[2]).toHaveTextContent(SCENARIO_UNREADABLE);
  expect(rows[2].textContent).not.toContain(EVIDENCE_SCENARIO_GONE);
  expect(rows[2].querySelector('q')).toHaveTextContent('Words on an unreadable one');
  // No record at all (a delete, or an import without its scenario): M24, not M85.
  expect(rows[3]).toHaveTextContent(EVIDENCE_SCENARIO_GONE);
  expect(rows[3].textContent).not.toContain(SCENARIO_UNREADABLE);
  expect(rows[3].querySelector('q')).toHaveTextContent('Words on a deleted one');
  // With a way to open a session given: an M24 or M85 row has nothing to open, so it is no control; a row with a title is one.
  for (const i of [2, 3, 4]) expect(within(rows[i]).queryByRole('button')).toBeNull();
  for (const i of [0, 1]) expect(within(rows[i]).getByRole('button')).toBeInTheDocument();
  // The rest of the panel is there.
  expect(screen.getByRole('heading', { name: 'Stub expert habit' })).toBeInTheDocument();
  expect(screen.getByText(STATE_NAME.repeated)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: PANEL_BUILDS_ON })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: PANEL_READ_CARD })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: TEACH_OFFER })).toBeInTheDocument();
});

test('a quote blanked by a delete shows no quotation marks', async () => {
  const record: HabitRecord = {
    habit: 'stub-e1',
    state: 'met',
    evidence: [ev('sess-1', 'stub-s1', 1 * DAY, 'unaided', ''), ev('sess-2', 'stub-s1', 2 * DAY, 'unaided', 'Kept words')],
  };
  panel({ id: 'stub-e1', records: [record] });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent('Stub bundled scenario'));
  const [kept, blank] = within(list).getAllByRole('listitem');
  expect(kept.querySelector('q')).toHaveTextContent('Kept words');
  expect(blank.querySelector('q')).toBeNull();
  expect(blank.textContent).not.toMatch(/["“”]/);
  expect(blank).toHaveTextContent(ENDING_TEXT.unaided);
});

// ---- The first view, and the whole card --------------------------------------------------------------------------------

test("the panel's first view needs no fetch, and Read the whole card fetches once", async () => {
  // The real catalog over the frozen content: a habit that is not the sample's, so its body is not held from the start.
  const raw = rawTestContent();
  const layout = layoutMap(raw.cards);
  const { catalog, fetched } = pageCatalog();
  const held = new Set(sampleCardIds(raw.scenarios));
  const habit = layout.nodes.find((n) => n.kind === 'habit' && !held.has(n.id))!;
  expect(habit).toBeDefined();
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const record: HabitRecord = { habit: habit.id, state: 'practised', evidence: [ev('sess-1', 'friday-signature', DAY, 'unaided', 'Some words')] };
  const user = userEvent.setup({ delay: null });
  render(
    <NodePanel id={habit.id} kind="habit" layout={layout} catalog={catalog} store={stubStore()} records={[record]} onClose={() => {}} onGoTo={() => {}} />,
  );
  const summary = catalog.summary(habit.id)!;
  expect(screen.getByRole('heading', { name: habit.name })).toBeInTheDocument();
  expect(screen.getByText(summary.one_line)).toBeInTheDocument();
  expect(screen.getByText(summary.when_to_use)).toBeInTheDocument();
  expect(screen.getByText(sourceLine({ kind: 'habit', name: habit.name, provenance: catalog.provenance(habit.id)! }))).toBeInTheDocument();
  expect(screen.getByText(STATE_NAME.practised)).toBeInTheDocument();
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getByRole('listitem')).toHaveTextContent(catalog.scenario('friday-signature').title));
  // Nothing fetched for the first view.
  expect(fetched).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: PANEL_READ_CARD }));
  expect(await screen.findByRole('heading', { name: CARD_KEY_IDEAS })).toBeInTheDocument();
  const cardFile = fetched.filter((f) => !f.startsWith('depth:'));
  expect(cardFile).toEqual([`${habit.id}.json`]);
  // Each thing asked for, asked once; and the button is gone, so it cannot be asked for again.
  expect(new Set(fetched).size).toBe(fetched.length);
  expect(screen.queryByRole('button', { name: PANEL_READ_CARD })).toBeNull();
  // Focus never rests on nothing: it moves to the card that took the button's place.
  expect(dialog()).toContainElement(document.activeElement as HTMLElement);
  expect(document.activeElement).not.toBe(document.body);
});

test("offline, Read the whole card shows the cards' alert and the rest stays", async () => {
  const raw = rawTestContent();
  const layout = layoutMap(raw.cards);
  const { catalog } = pageCatalog({ offline: true });
  const held = new Set(sampleCardIds(raw.scenarios));
  const habit = layout.nodes.find((n) => n.kind === 'habit' && !held.has(n.id))!;
  const user = userEvent.setup({ delay: null });
  render(<NodePanel id={habit.id} kind="habit" layout={layout} catalog={catalog} store={stubStore()} records={[]} onClose={() => {}} onGoTo={() => {}} />);
  await user.click(screen.getByRole('button', { name: PANEL_READ_CARD }));
  expect(await screen.findByRole('alert')).toHaveTextContent(CARDS_FAILED);
  // The rest stays: the compact card, the evidence section, and the button, to try again.
  expect(screen.getByRole('heading', { name: habit.name })).toBeInTheDocument();
  expect(screen.getByText(catalog.summary(habit.id)!.one_line)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: PANEL_EVIDENCE })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: PANEL_READ_CARD })).toHaveFocus();
  expect(screen.queryByRole('heading', { name: CARD_KEY_IDEAS })).toBeNull();
});

// ---- Links ---------------------------------------------------------------------------------------------------------------

test("every general move shows what the expert's habit adds", async () => {
  const { onGoTo, user } = panel({ id: 'stub-e1' });
  const links = LAYOUT.links.filter((k) => k.from === 'stub-e1');
  expect(links.length).toBe(2);
  const list = listUnder(PANEL_BUILDS_ON);
  const items = within(list).getAllByRole('listitem');
  expect(items).toHaveLength(links.length);
  for (const [i, k] of links.entries()) {
    expect(within(items[i]).getByRole('button', { name: card(k.to).name })).toBeInTheDocument();
    expect(items[i]).toHaveTextContent(PANEL_ADDS(k.adds));
  }
  await user.click(within(list).getByRole('button', { name: 'Stub general two' }));
  expect(onGoTo).toHaveBeenCalledWith('stub-u2', 'habit');
});

test('a universal habit has no general moves section', () => {
  panel({ id: 'stub-u1' });
  expect(screen.queryByRole('heading', { name: PANEL_BUILDS_ON })).toBeNull();
});

test("a habit's panel lists the topics that name it, and each moves to its node", async () => {
  const { onGoTo, user } = panel({ id: 'stub-e1' });
  const node = LAYOUT.nodes.find((n) => n.id === 'stub-e1')!;
  expect(node.topics.length).toBe(2);
  const list = listUnder(PANEL_TOPIC_CARDS);
  const buttons = within(list).getAllByRole('button');
  expect(buttons.map((b) => b.textContent)).toEqual(node.topics.map((t) => card(t).name));
  for (const t of node.topics) {
    await user.click(within(list).getByRole('button', { name: card(t).name }));
    expect(onGoTo).toHaveBeenLastCalledWith(t, 'topic');
  }
});

test('a place whose name cannot be found is left out of a list, and its id is never shown', () => {
  // A layout that names a habit and a topic neither it nor the catalog holds: in a general move, the topics, the habits and the related.
  const ghosted: MapLayout = {
    ...LAYOUT,
    links: [...LAYOUT.links, { from: 'stub-e1', to: 'stub-ghost-h', adds: 'What a ghost adds' }],
    nodes: LAYOUT.nodes.map((n) =>
      n.id === 'stub-e1'
        ? { ...n, topics: [...n.topics, 'stub-ghost-t'] }
        : n.id === 'stub-t1'
          ? { ...n, habits: [...n.habits, 'stub-ghost-h'], related: [...n.related, 'stub-ghost-t'] }
          : n,
    ),
  };
  const { unmount } = panel({ id: 'stub-e1', layout: ghosted });
  expect(within(listUnder(PANEL_BUILDS_ON)).getAllByRole('listitem')).toHaveLength(2);
  expect(within(listUnder(PANEL_TOPIC_CARDS)).getAllByRole('listitem')).toHaveLength(2);
  expect(dialog().textContent).not.toContain('stub-ghost');
  expect(dialog().textContent).not.toContain('What a ghost adds');
  unmount();
  panel({ id: 'stub-t1', layout: ghosted });
  expect(within(listUnder(TOPIC_PANEL_HABITS)).getAllByRole('button').map((b) => b.textContent)).toEqual(['Stub expert habit', 'Stub general one']);
  expect(within(listUnder(TOPIC_PANEL_RELATED)).getAllByRole('button').map((b) => b.textContent)).toEqual(['Stub other terms']);
  expect(dialog().textContent).not.toContain('stub-ghost');
});

test("once a topic's whole card is shown, its sections replace the compact pair, so no two regions share a name", async () => {
  const t1 = card('stub-t1') as Extract<Card, { kind: 'topic' }>;
  const { user } = panel({ id: 'stub-t1' });
  expect(screen.getAllByRole('region', { name: CARD_WHAT_IT_IS })).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: PANEL_READ_CARD }));
  await screen.findByRole('region', { name: CARD_TERMS });
  for (const h of [CARD_WHAT_IT_IS, CARD_WHAT_TO_ASK]) expect(screen.getAllByRole('region', { name: h }), h).toHaveLength(1);
  const names = screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby') && document.getElementById(r.getAttribute('aria-labelledby')!)?.textContent);
  expect(new Set(names).size).toBe(names.length);
  // The whole card still holds what the compact pair said.
  expect(screen.getByRole('region', { name: CARD_WHAT_IT_IS })).toHaveTextContent(t1.what_it_is);
  expect(within(screen.getByRole('region', { name: CARD_WHAT_TO_ASK })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(t1.what_to_ask);
});

test("a topic's panel shows its card, the habits and topics it names, and the no-progress line, and no state, evidence or teach-back even when records are given", async () => {
  const t1 = card('stub-t1') as Extract<Card, { kind: 'topic' }>;
  const node = LAYOUT.nodes.find((n) => n.id === 'stub-t1')!;
  // Records that name the topic's own id, with evidence and a state: none of it is shown.
  const records: HabitRecord[] = [
    { habit: 'stub-t1', state: 'repeated', evidence: [ev('sess-9', 'stub-s1', DAY, 'unaided', 'Words on a topic')] },
    { habit: 'stub-e1', state: 'taught_back', evidence: [ev('sess-8', 'stub-s1', DAY, 'unaided', 'Words on a habit')] },
  ];
  const { onGoTo, user } = panel({ id: 'stub-t1', records });
  expect(screen.getByRole('dialog', { name: 'Stub terms' })).toBeInTheDocument();
  expect(screen.getByText(sourceLine({ kind: 'topic', name: t1.name, provenance: t1.provenance }))).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: CARD_WHAT_IT_IS })).getByText(t1.what_it_is)).toBeInTheDocument();
  const asks = within(screen.getByRole('region', { name: CARD_WHAT_TO_ASK })).getAllByRole('listitem').map((li) => li.textContent);
  expect(asks).toEqual(t1.what_to_ask);
  const habits = within(listUnder(TOPIC_PANEL_HABITS)).getAllByRole('button');
  expect(habits.map((b) => b.textContent)).toEqual(node.habits.map((h) => card(h).name));
  await user.click(habits[0]);
  expect(onGoTo).toHaveBeenLastCalledWith(node.habits[0], 'habit');
  const related = within(listUnder(TOPIC_PANEL_RELATED)).getAllByRole('button');
  expect(related.map((b) => b.textContent)).toEqual(['Stub other terms']);
  await user.click(related[0]);
  expect(onGoTo).toHaveBeenLastCalledWith('stub-t2', 'topic');
  expect(screen.getByText(TOPIC_NO_PROGRESS)).toBeInTheDocument();
  // The whole card, on request.
  await user.click(screen.getByRole('button', { name: PANEL_READ_CARD }));
  expect(await screen.findByRole('region', { name: CARD_WHY_BUSINESS_CARES })).toHaveTextContent(t1.why_business_cares);
  // No state, no evidence, no teach-back.
  const text = dialog().textContent!;
  for (const s of [...Object.values(STATE_NAME), NOT_MET_YET, PANEL_EVIDENCE, PANEL_NO_EVIDENCE, TEACH_OFFER, TEACH_NOT_YET_OPEN, 'Words on a topic', 'Words on a habit']) {
    expect(text, s).not.toContain(s);
  }
  expect(screen.queryByRole('heading', { name: PANEL_BUILDS_ON })).toBeNull();
});

// ---- The whole card --------------------------------------------------------------------------------------------------------

test('the whole card shows every section of a topic card and of a habit card under its heading', () => {
  const t = card('stub-t1') as Extract<Card, { kind: 'topic' }>;
  const { unmount } = render(<WholeCard card={t} />);
  const under = (h: string) => screen.getByRole('region', { name: h });
  const items = (h: string) => within(under(h)).getAllByRole('listitem').map((li) => li.textContent);
  expect(under(CARD_WHAT_IT_IS)).toHaveTextContent(t.what_it_is);
  expect(under(CARD_WHY_BUSINESS_CARES)).toHaveTextContent(t.why_business_cares);
  expect(items(CARD_USUAL_POSITIONS)).toEqual(t.usual_positions);
  expect(items(CARD_WHAT_TO_ASK)).toEqual(t.what_to_ask);
  expect(items(CARD_PITFALLS)).toEqual(t.pitfalls.map((p) => `${p.sign}: ${p.remedy}`));
  expect(items(CARD_CHECK_QUESTIONS)).toEqual(t.check_questions);
  for (const g of t.glossary) {
    expect(within(under(CARD_TERMS)).getByText(g.term)).toBeInTheDocument();
    expect(within(under(CARD_TERMS)).getByText(g.meaning)).toBeInTheDocument();
  }
  unmount();

  const h = card('stub-e1') as Extract<Card, { kind: 'habit' }>;
  render(<WholeCard card={h} />);
  expect(items(CARD_WHEN_TO_USE)).toEqual(h.when_to_use);
  expect(items(CARD_WHEN_NOT_TO)).toEqual(h.when_not);
  expect(items(CARD_KEY_IDEAS)).toEqual(h.key_ideas);
  expect(items(CARD_WRONG_TURNS)).toEqual(h.misconceptions);
  expect(items(CARD_WHAT_TO_LOOK_FOR)).toEqual(h.criteria.map((c) => c.statement));
  expect(items(CARD_EXAMPLES)).toEqual(h.examples);
  expect(items(CARD_PITFALLS)).toEqual(h.pitfalls.map((p) => `${p.sign}: ${p.remedy}`));
  for (const rung of ['novice', 'competent', 'expert'] as const) expect(under(RUNG_NAME[rung])).toHaveTextContent(h.levels[rung]);
  // The levels come after the other sections, in the rungs' order.
  const headings = screen.getAllByRole('heading').map((e) => e.textContent);
  expect(headings.slice(-3)).toEqual([RUNG_NAME.novice, RUNG_NAME.competent, RUNG_NAME.expert]);
  // No text box and nothing to send.
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

test('the panel never shows a source skill', async () => {
  for (const id of ['stub-e1', 'stub-t1']) {
    const { user, unmount } = panel({ id, records: [{ habit: 'stub-e1', state: 'repeated', evidence: [ev('s', 'stub-s1', DAY, 'unaided', 'w')] }] });
    await user.click(screen.getByRole('button', { name: PANEL_READ_CARD }));
    await screen.findByRole('region', { name: id === 'stub-e1' ? CARD_KEY_IDEAS : CARD_TERMS });
    expect(document.body.innerHTML).not.toContain(SOURCE_SKILL);
    unmount();
  }
});

// ---- Teach-back ------------------------------------------------------------------------------------------------------------

test('Teach it back appears only from Repeated', async () => {
  const states: (HabitState | 'none')[] = ['none', 'met', 'practised', 'repeated', 'taught_back'];
  for (const s of states) {
    const records: HabitRecord[] = s === 'none' ? [] : [{ habit: 'stub-e1', state: s, evidence: [] }];
    const { onTeachBack, user, unmount } = panel({ id: 'stub-e1', records });
    const offered = s === 'repeated' || s === 'taught_back';
    if (offered) {
      await user.click(screen.getByRole('button', { name: TEACH_OFFER }));
      expect(onTeachBack, s).toHaveBeenCalledWith('stub-e1');
      expect(screen.queryByText(TEACH_NOT_YET_OPEN), s).toBeNull();
    } else {
      expect(screen.queryByRole('button', { name: TEACH_OFFER }), s).toBeNull();
      expect(screen.getByText(TEACH_NOT_YET_OPEN), s).toBeInTheDocument();
    }
    unmount();
  }
  // With nothing to open it yet, the offer is not drawn; the line before Repeated still is.
  const { unmount } = panel({ id: 'stub-e1', records: [{ habit: 'stub-e1', state: 'repeated', evidence: [] }], onTeachBack: undefined });
  expect(screen.queryByText(TEACH_OFFER)).toBeNull();
  unmount();
  panel({ id: 'stub-e1', records: [{ habit: 'stub-e1', state: 'met', evidence: [] }], onTeachBack: undefined });
  expect(screen.getByText(TEACH_NOT_YET_OPEN)).toBeInTheDocument();
});

// ---- No-evidence mode, and the dialog ----------------------------------------------------------------------------------------

test('with records null no evidence section is drawn', async () => {
  panel({ id: 'stub-e1', records: null });
  expect(screen.getByRole('heading', { name: 'Stub expert habit' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: PANEL_BUILDS_ON })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: PANEL_READ_CARD })).toBeInTheDocument();
  const text = dialog().textContent!;
  for (const s of [PANEL_EVIDENCE, PANEL_NO_EVIDENCE, NOT_MET_YET, ...Object.values(STATE_NAME), TEACH_OFFER, TEACH_NOT_YET_OPEN]) expect(text, s).not.toContain(s);
});

test('the panel is a dialog named by its card, takes focus when it opens, keeps Tab inside, and closes on Escape and Close', async () => {
  const { onClose, user } = panel({ id: 'stub-e1' });
  const d = screen.getByRole('dialog', { name: 'Stub expert habit' });
  expect(d).not.toHaveAttribute('aria-modal');
  expect(screen.getByRole('heading', { name: 'Stub expert habit' })).toHaveFocus();
  // Tab from the last control comes back to the first, and Shift+Tab from the first goes to the last.
  const controls = within(d).getAllByRole('button');
  for (let i = 0; i < controls.length; i++) await user.tab();
  expect(d).toContainElement(document.activeElement as HTMLElement);
  await user.tab();
  expect(d).toContainElement(document.activeElement as HTMLElement);
  await focusOn(controls[controls.length - 1]);
  await user.tab();
  expect(controls[0]).toHaveFocus();
  await user.tab({ shift: true });
  expect(controls[controls.length - 1]).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: PANEL_CLOSE }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

// ---- Teach-back tries (M4 Task 5) ----------------------------------------------------------------------------------------

const tb = (id: string, at: number, parts: { when?: string; whenNot?: string; answered?: string }, taught = false): TeachBack => ({
  id,
  at,
  explanation: 'MENTOR-NEVER: the learner explanation',
  caseText: 'A case',
  question: 'A question',
  answer: 'An answer',
  read: {
    when: { shown: parts.when !== undefined, quote: parts.when ?? '' },
    whenNot: { shown: parts.whenNot !== undefined, quote: parts.whenNot ?? '' },
    answered: { shown: parts.answered !== undefined, quote: parts.answered ?? '' },
  },
  note: 'MENTOR-NOTE: the mentor says this in its own words',
  taught,
});
const PARTS = [CARD_WHEN_TO_USE, CARD_WHEN_NOT_TO, TEACH_PART_ANSWER_NAME];

test("each teach-back try is a dated evidence row with the learner's credited words", async () => {
  const record: HabitRecord = {
    habit: 'stub-e1',
    state: 'taught_back',
    evidence: [ev('sess-1', 'stub-s1', 10 * DAY, 'unaided', 'My first words')],
    teachBacks: [
      tb('t1', 20 * DAY, { when: 'I would reach for it when the cap is low' }),
      tb('t2', 40 * DAY, { when: 'when the vendor holds the data', whenNot: 'not when the deal is a pilot', answered: 'because the risk is theirs' }, true),
    ],
  };
  panel({ id: 'stub-e1', records: [record] });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
  const rows = within(list).getAllByRole('listitem');
  // Newest first, with the evidence row among them by its date.
  expect(rows[0]).toHaveTextContent(TAUGHT_BACK_ROW(formatDay(40 * DAY)));
  expect(rows[1]).toHaveTextContent(TAUGHT_BACK_ROW(formatDay(20 * DAY)));
  expect(rows[2]).toHaveTextContent('My first words');
  // A credited part is labelled and quotes the learner's words, and only those.
  const full = rows[0].querySelectorAll('q');
  expect([...full].map((q) => q.textContent)).toEqual(['when the vendor holds the data', 'not when the deal is a pilot', 'because the risk is theirs']);
  expect(rows[0]).toHaveTextContent(PART_IN_YOUR_WORDS(CARD_WHEN_TO_USE));
  expect(rows[0]).toHaveTextContent(PART_IN_YOUR_WORDS(CARD_WHEN_NOT_TO));
  expect(rows[0]).toHaveTextContent(PART_IN_YOUR_WORDS(TEACH_PART_ANSWER_NAME));
  expect(rows[0]).toHaveTextContent("Your answer to the first-year's question, in your words:");
  // One credited part: its words; the two uncredited parts show their name only.
  expect([...rows[1].querySelectorAll('q')].map((q) => q.textContent)).toEqual(['I would reach for it when the cap is low']);
  expect(rows[1]).toHaveTextContent(PART_IN_YOUR_WORDS(CARD_WHEN_TO_USE));
  expect(rows[1]).toHaveTextContent(CARD_WHEN_NOT_TO);
  expect(rows[1].textContent).not.toContain(PART_IN_YOUR_WORDS(CARD_WHEN_NOT_TO));
  expect(rows[1].textContent).not.toContain(PART_IN_YOUR_WORDS(TEACH_PART_ANSWER_NAME));
  expect(rows[1].textContent).not.toContain(NOTHING_CREDITED);
  // The mentor's words and the sent text are not the learner's quoted words here.
  expect(list.textContent).not.toContain('MENTOR-NOTE');
  expect(list.textContent).not.toContain('MENTOR-NEVER');
});

test('a try with no credited part names the parts only', async () => {
  const record: HabitRecord = { habit: 'stub-e1', state: 'repeated', evidence: [], teachBacks: [tb('t1', 5 * DAY, {})] };
  panel({ id: 'stub-e1', records: [record] });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  const row = within(list).getByRole('listitem');
  expect(row).toHaveTextContent(TAUGHT_BACK_ROW(formatDay(5 * DAY)));
  expect(row).toHaveTextContent(NOTHING_CREDITED);
  for (const p of PARTS) {
    expect(row).toHaveTextContent(p);
    expect(row.textContent).not.toContain(PART_IN_YOUR_WORDS(p));
  }
  expect(row.querySelector('q')).toBeNull();
  // Tries are evidence: the panel does not say there is none.
  expect(screen.queryByText(PANEL_NO_EVIDENCE)).toBeNull();
});

test('a part the reading did not credit is not credited here, even with words stored for it', async () => {
  const notShown = tb('t1', 5 * DAY, {});
  notShown.read.when = { shown: false, quote: 'words the reading kept but did not credit' };
  notShown.read.answered = { shown: false, quote: 'an answer it did not credit' };
  const record: HabitRecord = { habit: 'stub-e1', state: 'repeated', evidence: [], teachBacks: [notShown] };
  panel({ id: 'stub-e1', records: [record] });
  const row = within(await screen.findByRole('list', { name: PANEL_EVIDENCE })).getByRole('listitem');
  expect(row).toHaveTextContent(NOTHING_CREDITED);
  expect(row.querySelector('q')).toBeNull();
  expect(row.textContent).not.toContain('words the reading kept');
  expect(row.textContent).not.toContain('an answer it did not credit');
  for (const p of PARTS) expect(row.textContent).not.toContain(PART_IN_YOUR_WORDS(p));
});

test('two tries on the same day are listed newest first, and a try at the same moment as an evidence row comes after it', async () => {
  const HOUR = 3_600_000;
  // 10:00 and 13:00 UTC: the same calendar day wherever the suite runs, within ten hours of UTC.
  const day = 30 * DAY + 8 * HOUR;
  const record: HabitRecord = {
    habit: 'stub-e1',
    state: 'taught_back',
    evidence: [ev('sess-1', 'stub-s1', day + 2 * HOUR, 'unaided', 'My words that morning')],
    teachBacks: [
      tb('t-early', day + 2 * HOUR, { when: 'the earlier try' }),
      tb('t-late', day + 5 * HOUR, { when: 'the later try' }, true),
    ],
  };
  panel({ id: 'stub-e1', records: [record] });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
  const rows = within(list).getAllByRole('listitem');
  expect(formatDay(day + 2 * HOUR)).toBe(formatDay(day + 5 * HOUR));
  expect(rows[0].querySelector('q')?.textContent).toBe('the later try');
  expect(rows[1]).toHaveTextContent('My words that morning');
  expect(rows[2].querySelector('q')?.textContent).toBe('the earlier try');
});

test('a teach-back row is never a link to a session', async () => {
  const record: HabitRecord = {
    habit: 'stub-e1',
    state: 'taught_back',
    evidence: [ev('sess-1', 'stub-s1', 10 * DAY, 'unaided', 'My first words')],
    teachBacks: [tb('t1', 20 * DAY, { when: 'when it is high' }, true)],
  };
  const { onOpenSession, user } = panel({ id: 'stub-e1', records: [record] });
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
  const row = within(list).getAllByRole('listitem')[0];
  expect(row).toHaveTextContent(TAUGHT_BACK_ROW(formatDay(20 * DAY)));
  expect(within(row).queryByRole('button')).toBeNull();
  expect(within(row).queryByRole('link')).toBeNull();
  await user.click(row);
  await user.click(within(row).getByText('when it is high'));
  expect(onOpenSession).not.toHaveBeenCalled();
  // The evidence row beside it still opens its session.
  await user.click(within(within(list).getAllByRole('listitem')[1]).getByRole('button'));
  expect(onOpenSession).toHaveBeenCalledWith('sess-1');
});
