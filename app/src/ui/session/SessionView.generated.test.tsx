// The session screen on a scenario a model wrote and the device keeps (source 'generated'). Moved here from
// SessionView.test.tsx; the shared helpers are in session-test-kit.tsx.
import 'fake-indexeddb/auto';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { catalogOf, type Catalog } from '@/content/catalog';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import type { RawContent } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { rawTestContent } from '@/test-content';
import type { HabitRecord } from '@/engine/progress';
import { startSession, type SessionState } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import { Home } from '@/ui/Home';
import { CARDS_FAILED, CARDS_UNUSABLE, SessionView } from './SessionView';
import { createSession, useSession } from './useSession';
import { generatedLine } from './ReflectStage';
import { loadContent } from '@/content/load';
import { sampleOnlyRaw } from '@/content/fixtures/sample-only';
import { sourceLine } from '@/content/provenance';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import userEvent from '@testing-library/user-event';
import { BUILT_ON_EARLIER_LINE } from '@/ui/copy-batch-12';
import { content, s, crit, shown, STANDING_DRAFT, read, HIT, ack, store, at, mount, saved, send, ACKS, NOTE, VARIANT, driveFullSession, freshStore, focusWatch } from './session-test-kit';

beforeEach(async () => {
  await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

describe('a session on a generated scenario', () => {
  const g = writtenScenario();
  const LINE = generatedLine('scripted-model');
  /** A session on the written scenario at the start of a stage: the seed's, built with the engine, on the written copy's id. */
  const atG = (stage: 'frame' | 'analyse' | 'advise' | 'reflect', id = 'sess'): SessionState => ({ ...at(stage, 'guided', id), scenarioId: g.id });
  const readList = () => screen.getByRole('list', { name: 'What this answer showed' });
  const readCard = () => screen.getByRole('region', { name: "The mentor's read" });
  const isTick = (li: HTMLElement) => li.querySelector('[data-n]') !== null;
  beforeEach(async () => {
    await store.saveScenario(g);
  });

  test('"I\'m not sure" on a written point: the follow-up is worded on the deal, one call (paid run 3, finding 3)', async () => {
    const LINE_W = 'What would Dana give up for a week more?';
    const { user, provider } = await mount(atG('analyse', 'unsure-w'), [{ purpose: 'follow_up', reply: LINE_W }]);
    await user.click(screen.getByRole('button', { name: "I'm not sure" }));
    expect(await screen.findByText(LINE_W)).toBeInTheDocument();
    expect(provider.calls.map((x) => x.purpose)).toEqual(['follow_up']);
    await waitFor(async () => expect((await store.getSession<SessionState>('unsure-w'))?.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: LINE_W, worded: true }));
  });

  test('Reflect\'s cell names the facts its why rests on that the learner never saw: C1 for the question\'s own, C2 for another (copy batch 3)', async () => {
    // The why fact's why cites the how fact (later in the order); the how fact's why cites the who fact (earlier in the order: re-review N1).
    const citing: Scenario = {
      ...g,
      facts: g.facts.map((f) =>
        f.id === 'f-why'
          ? { ...f, why: 'Slipping costs the quarter, and the deal is 4% of its target.' }
          : f.id === 'f-how'
            ? { ...f, why: 'The size weighs most because support takes the first call from Northwind.' }
            : f),
    };
    await store.saveScenario(citing);
    const fact = (id: string) => g.facts.find((f) => f.id === id)!.text;
    const st = atG('reflect', 'c1c2');
    await mount({ ...st, asked: [], narrative: null });
    const cells = [...document.querySelectorAll('[data-unseen]')].map((x) => x.textContent);
    // The why question, not asked: its own fact (C1), then the how fact its why cites (C2).
    expect(cells).toContain(`It would have told you: ${fact('f-why')}`);
    expect(cells).toContain(`It also rests on: ${fact('f-how')}`);
    const row = screen.getByText(`It would have told you: ${fact('f-why')}`).closest('tr')!;
    expect(within(row).getByText(`It also rests on: ${fact('f-how')}`)).toBeInTheDocument();
    // The how row: C1 is its own fact, though the who fact it cites comes first in the scenario's order; the who fact is C2, after it.
    const how = screen.getByText(`It would have told you: ${fact('f-how')}`).closest('tr')!;
    const lines = [...how.querySelectorAll('[data-unseen]')].map((x) => x.textContent);
    expect(lines).toEqual([`It would have told you: ${fact('f-how')}`, `It also rests on: ${fact('f-who')}`]);
    // Asked, its own fact is no longer shown; the how fact still is, as C2.
    cleanup();
    await mount({ ...atG('reflect', 'c1c2-asked'), asked: [{ question: 'Why Friday?', fact: 'f-why', reply: fact('f-why') }], narrative: null });
    const asked = [...document.querySelectorAll('[data-unseen]')].map((x) => x.textContent);
    expect(asked).not.toContain(`It would have told you: ${fact('f-why')}`);
    expect(asked).toContain(`It also rests on: ${fact('f-how')}`);
  });

  test('nothing is shown to the learner about it', async () => {
    const stateAt = (stage: (typeof stages)[number]): SessionState => (stage === 'done' ? { ...atG('reflect'), stage: 'done' } : atG(stage));
    const stages = ['frame', 'analyse', 'advise', 'reflect', 'done'] as const;
    // The one-time coach marks and the look offer are the learner's settings, not the scenario's: both runs start with them seen.
    await store.saveSettings({ coachSeen: ['session-help', 'theme-offer'] });
    const without: string[] = [];
    for (const stage of stages) {
      await mount(stateAt(stage));
      without.push(document.body.textContent ?? '');
      cleanup();
    }
    const lost: Scenario = { ...g, points_planned: g.points.length + 2 };
    await store.saveScenario(lost);
    const withField: string[] = [];
    for (const stage of stages) {
      await mount(stateAt(stage));
      withField.push(document.body.textContent ?? '');
      cleanup();
    }
    expect(withField).toEqual(without);
    expect(without.every((x) => x.length > 0)).toBe(true);
  });

  test('the facts given before Advise: B4 and each fact as the colleague\'s turn on Advise, and B5 in Reflect\'s table (copy batch 2)', async () => {
    const relying: Scenario = { ...g, advise: { ...g.advise, relies: ['f-what'] } };
    await store.saveScenario(relying);
    const what = g.facts.find((f) => f.id === 'f-what')!;
    const advise = await mount({ ...atG('advise', 'b4'), adviseGiven: ['f-what'] });
    const block = document.querySelector('[data-before-advise]') as HTMLElement;
    expect(within(block).getByText(`Before you write, ${g.ask.name} adds what your note will need:`)).toBeInTheDocument();
    expect(within(block).getByText(what.text).closest('[data-speaker="colleague"]')).not.toBeNull();
    // Above the line that asks for the note.
    const ask = screen.getByText(`Write back to ${g.ask.name}. Five sentences or fewer.`);
    expect(block.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    advise.view.unmount();
    // None given: no block.
    const none = await mount(atG('advise', 'b4none'));
    expect(document.querySelector('[data-before-advise]')).toBeNull();
    none.view.unmount();
    await mount({ ...atG('reflect', 'b5'), adviseGiven: ['f-what'] });
    expect(screen.getByText(`Not asked. ${g.ask.name} gave it before Advise.`)).toBeInTheDocument();
  });

  test("Reflect's changed fact ends in one full stop when the fact carries its own (C5)", async () => {
    const fact = 'the limitation of liability clause carves out data breach claims from the cap.';
    const dotted: Scenario = { ...g, variant: { ...g.variant, changed_fact: fact } };
    await store.saveScenario(dotted);
    await mount(atG('reflect'));
    expect(screen.getByText(`Suppose ${fact} Would your answer to ${g.ask.name} still hold?`)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('..');
  });

  test.each([
    ['no mark of its own gets the full stop', 'the cap now carves out data breach claims', 'the cap now carves out data breach claims.'],
    ['a full stop inside a closing straight quotation mark loses the stop and keeps the mark', 'the customer wrote "we will not renew."', 'the customer wrote "we will not renew".'],
    ['a full stop inside a closing curly quotation mark loses the stop and keeps the mark', 'the customer wrote “we will not renew.”', 'the customer wrote “we will not renew”.'],
    ['a question mark is kept and no full stop is added', 'the customer asked whether the cap still applies?', 'the customer asked whether the cap still applies?'],
    ['an exclamation mark is kept and no full stop is added', 'the regulator opened an inquiry!', 'the regulator opened an inquiry!'],
  ])("Reflect's changed fact: %s (R3)", async (_, fact, shown) => {
    const marked: Scenario = { ...g, variant: { ...g.variant, changed_fact: fact } };
    await store.saveScenario(marked);
    await mount(atG('reflect'));
    const line = `Suppose ${shown} Would your answer to ${g.ask.name} still hold?`;
    expect(screen.getByText(line)).toBeInTheDocument();
  });

  test('the written fixture is a generated, unreviewed scenario that passes the checks', () => {
    expect(g).toMatchObject({ id: 'g-test-1', source: 'generated', generator_model: 'scripted-model', reviewed: false });
    expect(g.sample).toBeUndefined();
    expect(g.points.every((p) => p.press === undefined)).toBe(true);
    expect(content.check(g)).toEqual([]);
    expect(LINE).toBe('This scenario, its questions and its checklist were written by an AI model (scripted-model). No expert has reviewed them.');
  });

  test('a generated session runs Frame to Reflect and is saved done', async () => {
    const { user, onExit } = await driveFullSession(atG('frame'));
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    const st = await saved();
    expect(st.scenarioId).toBe(g.id);
    expect(st.stage).toBe('done');
    expect(st.points.map((p) => p.outcome)).toEqual(['unaided', 'shown', 'with_help']);
    expect(st.notes).toEqual([NOTE]);
    expect(st.variantNote).toBe(VARIANT);
  });

  test('on a generated scenario an unfound label is nowhere in the document while the point is open', async () => {
    const LABELS = g.points[0].notices.map((n) => n.label);
    const SAID = 'Dana is paid for the signature, not later.';
    const { user } = await mount(atG('analyse'), [read([false, false, true], SAID)]);
    await send(user, SAID);
    await screen.findByText(crit(0).nudge);
    expect(document.body.innerHTML).toContain(LABELS[2]);
    for (const l of [LABELS[0], LABELS[1]]) expect(document.body.innerHTML).not.toContain(l);
    await user.click(screen.getByRole('button', { name: 'Show me' }));
    await screen.findByRole('button', { name: 'Next' });
    for (const l of LABELS) expect(document.body.innerHTML).toContain(l);
  });

  test('every tick on a generated scenario sits beside words the learner typed', async () => {
    const FIRST = 'Dana is paid for the signature, not later.';
    const SECOND = 'Support takes the first call and finance pays.';
    const { user } = await mount(atG('analyse'), [read([false, false, true], FIRST), read([true, false, false], SECOND, ['who-else-is-affected']), ack(ACKS[0])]);
    const typed = [FIRST, SECOND];
    const check = (expected: number) => {
      const ticks = within(readList()).getAllByRole('listitem').filter(isTick);
      expect(ticks).toHaveLength(expected);
      for (const row of ticks) {
        const q = row.querySelector('q')!.textContent!.replace(/…$/, '');
        expect(q.length).toBeGreaterThan(0);
        expect(typed.some((t) => t.includes(q))).toBe(true);
      }
    };
    await send(user, FIRST);
    await screen.findByText(crit(0).nudge);
    check(1);
    await send(user, SECOND);
    await screen.findByText(shown(ACKS[0], 0));
    check(2);
  });

  // The scenario's and its cards' own strings are taken out before it looks: this proves the app's own text holds no
  // number, not that a model's does. The next test covers the model's text.
  test("the app's own text on a generated session's screens holds no percentage or score", async () => {
    const strings = (v: unknown): string[] =>
      typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
    const known = [...new Set([...strings(g), ...g.points.flatMap((p) => strings(content.habit(p.habit)))])]
      .filter((x) => /\S\s+\S/.test(x))
      .sort((a, b) => b.length - a.length);
    let screens = 0;
    const check = () => {
      screens++;
      const nodes: string[] = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push(n.textContent ?? '');
      let rest = nodes.join('\n');
      for (const k of known) rest = rest.split(k).join('\n');
      expect(rest).not.toMatch(/%|percent|\bscore|\brank|\bstreak|\bpoints? scored/i);
      for (const m of rest.matchAll(/\d+\s*(?:of|\/)\s*\d+/g)) expect(m[0]).toMatch(/^\d+ of \d+$|^\d+ \/ (?:1500|300)$/);
    };
    await driveFullSession(atG('frame'), check);
    // Frame, three points, Advise, Reflect, and Reflect once the changed fact is answered.
    expect(screens).toBe(7);
    expect(screen.getAllByText(LINE).length).toBeGreaterThan(0);
  });

  test('on a generated session, a placement reason or a narrative sentence the model wrote with a percentage is not shown', async () => {
    const SAID = 'Support takes the first call and finance pays.';
    const REASON = 'This answer covers about 80% of the teams who carry the term.';
    const { user } = await mount(atG('analyse'), [read(HIT, SAID, ['who-else-is-affected'], 'competent'), ack(`${ACKS[0]}\n\n${REASON}`)]);
    await send(user, SAID);
    await screen.findByText(shown(ACKS[0], 0));
    // The rung is marked, and the reason under it is not the model's.
    expect(within(readCard()).getByText('This answer')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(REASON);
    expect(document.body.textContent).not.toMatch(/\d\s*%/);
    expect((await saved()).points[0].read!.reason).toBeNull();
    cleanup();

    const KEPT = 'Your answers were strongest on who lives with the deal after signing.';
    const DROPPED = 'You found 50% of what an expert would.';
    const atReflect: SessionState = { ...atG('reflect', 'narr') };
    atReflect.points = atReflect.points.map((p, i) =>
      i === 0
        ? {
            ...p,
            outcome: 'unaided',
            help: [],
            followUps: 0,
            turns: [{ role: 'learner', text: SAID }],
            read: { found: [{ answer: 0, start: 0, end: SAID.length, text: SAID }, null, null], placement: 'expert', reason: null, dropped: 0 },
          }
        : p,
    );
    await mount(atReflect, [{ purpose: 'reflect_narrative', reply: `${KEPT} ${DROPPED}` }]);
    expect(await screen.findByText(KEPT)).toBeInTheDocument();
    expect(screen.getAllByText(LINE).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain(DROPPED);
    // No figure the model wrote. The scenario's own facts, shown in Reflect's table where the learner never saw them (copy batch 3, C1
    // and C2), may hold one ("about 4% of this quarter's target"): they are the scenario's words, not the model's, and are left out here.
    const body = document.body.cloneNode(true) as HTMLElement;
    body.querySelectorAll('[data-unseen]').forEach((x) => x.remove());
    expect(body.textContent).not.toMatch(/\d\s*%/);
    expect((await saved('narr')).narrative).toBe(KEPT);
  });

  test("a generated scenario says an AI model wrote it, with the model's name, once on every screen: under the title (Task 20)", async () => {
    const titleLine = () => screen.getByText(`Scenario: ${g.title}`);
    /** The line sits right under the scenario title, in the interface's font. */
    const underTitle = () => {
      const line = titleLine().nextElementSibling as HTMLElement;
      expect(line.textContent).toBe(LINE);
      expect(line.style.fontFamily).not.toBe('var(--font-voice)');
    };

    // Frame.
    const frame = await mount(atG('frame', 'f'));
    underTitle();
    expect(screen.getAllByText(LINE)).toHaveLength(1);
    frame.view.unmount();

    // Analyze: under the title only; the read, with its standing line, does not say it again (the design session: once per screen).
    const SAID = 'Support takes the first call and finance pays.';
    const analyse = await mount(atG('analyse', 'a'), [read(HIT, SAID, ['who-else-is-affected']), ack(ACKS[0])]);
    underTitle();
    await send(analyse.user, SAID);
    await screen.findByText(shown(ACKS[0], 0));
    expect(within(readCard()).getByText("This is the AI mentor's reading of your answer.")).toBeInTheDocument();
    expect(within(readCard()).queryByText(LINE)).toBeNull();
    expect(screen.getAllByText(LINE)).toHaveLength(1);
    analyse.view.unmount();

    // Advise.
    const advise = await mount(atG('advise', 'v'));
    underTitle();
    expect(screen.getAllByText(LINE)).toHaveLength(1);
    advise.view.unmount();

    // Reflect: under the title only, with every read it holds open: not beside the standing line, not in a read.
    const reflect = await mount(atG('reflect', 'r'));
    underTitle();
    const draftLine = screen.getByText(STANDING_DRAFT);
    expect(draftLine.nextElementSibling?.textContent ?? '').not.toBe(LINE);
    const rows = screen.getAllByRole('button', { name: /^Show the read for / });
    expect(rows).toHaveLength(g.points.length);
    for (const b of rows) await reflect.user.click(b);
    const reads = screen.getAllByRole('region', { name: /^The mentor's read for / });
    expect(reads).toHaveLength(g.points.length);
    for (const r of reads) expect(within(r).queryByText(LINE)).toBeNull();
    expect(screen.getAllByText(LINE)).toHaveLength(1);
    reflect.view.unmount();

    // With no model named, the line says so in a word.
    const unnamed = { ...writtenScenario('g-unnamed'), generator_model: undefined };
    await store.saveScenario(unnamed);
    const u = await mount({ ...atG('frame', 'u'), scenarioId: unnamed.id });
    expect(screen.getByText(generatedLine('unknown'))).toBeInTheDocument();
    u.view.unmount();

    // A look-alike built on a scenario another model wrote names both (M139, the lead's label A), once, under the title.
    const both = { ...writtenScenario('g-both'), earlier_model: 'earlier-model' };
    await store.saveScenario(both);
    const b = await mount({ ...atG('frame', 'b'), scenarioId: both.id });
    expect(screen.getAllByText(BUILT_ON_EARLIER_LINE('scripted-model', 'earlier-model'))).toHaveLength(1);
    expect(screen.queryByText(LINE)).toBeNull();
    b.view.unmount();
    // The same model, or a white-space-only name, keeps today's line.
    for (const earlier_model of ['scripted-model', ' scripted-model ']) {
      const same = { ...writtenScenario(`g-same-${earlier_model.length}`), earlier_model };
      await store.saveScenario(same);
      const v = await mount({ ...atG('frame', `same-${earlier_model.length}`), scenarioId: same.id });
      expect(screen.getAllByText(LINE)).toHaveLength(1);
      expect(screen.queryByText(/written by AI models/)).toBeNull();
      v.view.unmount();
    }

    // A seed's session says nothing of the kind.
    await mount(at('frame', 'guided', 'seed'));
    expect(screen.queryByText(/written by an AI model \(/)).toBeNull();
  });

  test('a written scenario stored before a card it names was marked sample-only still opens and finishes', async () => {
    const marked = loadContent(sampleOnlyRaw());
    expect(marked.sampleOnly(g.points[0].habit)).toBe(true);
    const { user, onExit } = await mount(atG('reflect', 'before'), [], undefined, marked);
    await user.click(screen.getByRole('button', { name: 'Done for now' }));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
    expect((await saved('before')).stage).toBe('done');
  });

  test('a stored scenario that no longer passes the checks is treated as missing', async () => {
    const bad = writtenScenario('g-bad');
    bad.points[0] = { ...bad.points[0], target: 'no-such-criterion' };
    await store.saveScenario(bad);
    const st = { ...atG('frame', 'bad'), scenarioId: bad.id };
    await store.saveSession(st);
    const onExit = vi.fn();
    render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId={st.id} onExit={onExit} />);
    // From the moment the session route shows, focus never rests on nothing.
    const watch = focusWatch();
    expect(await screen.findByText('This session could not be found.')).toBeInTheDocument();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    expect(screen.queryByText(bad.points[0].question)).toBeNull();
    const home = screen.getByRole('button', { name: 'Back to Home' });
    expect(home).toHaveFocus();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(home).toHaveFocus();
    watch.stop();
    expect(watch.lost).toEqual([]);
    await userEvent.click(home);
    expect(onExit).toHaveBeenCalledTimes(1);
    // The session is marked as one that cannot open, and nothing else in it changed.
    expect(await saved('bad')).toEqual({ ...st, cannotOpen: true });
  });

  test('a stored scenario of another source is treated as missing', async () => {
    const seedish = { ...writtenScenario('g-seedish'), source: 'seed' as const, generator_model: undefined };
    await store.saveScenario(seedish);
    const st = { ...atG('frame', 'seedish'), scenarioId: seedish.id };
    await store.saveSession(st);
    render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId={st.id} />);
    expect(await screen.findByText('This session could not be found.')).toBeInTheDocument();
  });

  test('the reasons the picker gave are on the stored session', async () => {
    const plan = [
      { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: 'Next in the order.' },
      { habit: 'why-now', criterion: 'what-date-is-for', reason: 'Practiced once; one more makes it a habit.' },
      { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: 'Closes the chain.' },
    ];
    const id = await createSession(store, g, 'guided', plan);
    const first = await saved(id);
    expect(first.plan).toEqual(plan);
    expect(first.scenarioId).toBe(g.id);
    // It runs, and every save keeps the plan.
    render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId={id} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Why Friday\?/ }));
    await user.click(screen.getByRole('button', { name: "I'm ready" }));
    await screen.findByText(g.points[0].question);
    await waitFor(async () => expect((await saved(id)).stage).toBe('analyse'));
    expect((await saved(id)).plan).toEqual(plan);
    // Without a plan, none is stored.
    expect('plan' in (await saved(await createSession(store, g, 'guided')))).toBe(false);
  });

  test('a finished generated session moves the habit map as a seed does', async () => {
    const finishAt = async (st: SessionState) => {
      const { user, onExit } = await mount(st);
      await user.click(screen.getByRole('button', { name: 'Done for now' }));
      await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
      const done = await saved(st.id);
      const records = await store.getHabits<HabitRecord>();
      cleanup();
      return { done, records };
    };
    const gen = await finishAt(atG('reflect', 'gen'));
    // A fresh browser for the seed, so neither run sees the other's records.
    await freshStore();
    const seed = await finishAt(at('reflect', 'guided', 'seed'));

    expect(gen.done.stage).toBe('done');
    expect(gen.done.map).toEqual(seed.done.map);
    expect(gen.done.map!.length).toBe(g.points.length);
    const states = (rs: HabitRecord[]) => Object.fromEntries(rs.map((r) => [r.habit, r.state]));
    expect(states(gen.records)).toEqual(states(seed.records));
    for (const r of gen.records) {
      expect(r.evidence).toHaveLength(1);
      expect(r.evidence[0]).toMatchObject({ sessionId: 'gen', scenarioId: g.id });
    }
  });

  test('in one session a reviewed card and an unreviewed card each carry their own source line', async () => {
    const raw = rawTestContent();
    const cards = raw.cards.map((c) => {
      const copy = structuredClone(c) as { id: string; provenance: { reviewed: boolean } };
      if (copy.id === 'who-else-is-affected') copy.provenance = { ...copy.provenance, reviewed: true };
      return copy;
    });
    const mixed = loadContent({ ...raw, cards });
    const reviewedCard = mixed.habit('who-else-is-affected');
    const draftCard = mixed.habit('why-now');
    expect(reviewedCard.provenance.reviewed).toBe(true);
    expect(draftCard.provenance.reviewed).toBe(false);
    const A0 = 'Support takes the first call and finance pays.';
    const A1 = 'Their quarter closes on Friday and the deal counts.';
    const NOW_ACK = 'You tied Friday to the quarter.';
    const { user } = await mount(atG('analyse'), [read(HIT, A0, ['who-else-is-affected']), ack(ACKS[0]), read(HIT, A1, ['why-now']), ack(NOW_ACK)], undefined, mixed);
    const addsLine = () => {
      const adds = screen.getByRole('region', { name: 'What an expert adds' });
      const paras = [...adds.querySelectorAll('p')].map((p) => p.textContent);
      return { reasoning: paras[0], source: paras.at(-1) };
    };

    await send(user, A0);
    await screen.findByText(shown(ACKS[0], 0));
    expect(addsLine()).toEqual({ reasoning: crit(0).reasoning, source: sourceLine(reviewedCard) });
    expect(addsLine().source).not.toContain('Draft');

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText(g.points[1].question);
    await send(user, A1);
    await screen.findByText(shown(NOW_ACK, 1));
    // The unreviewed card is used like any other: its reasoning shows, labelled as a draft.
    expect(addsLine()).toEqual({ reasoning: crit(1).reasoning, source: sourceLine(draftCard) });
    expect(addsLine().source).toContain('Draft, not yet reviewed by an expert.');

    // Nothing on the session path asks whether a card is reviewed before using it. This is a tripwire, not a proof:
    // it reads the source text of the two files that resolve a session's content and fails if either mentions a
    // card's provenance or a `.reviewed` flag, so a change that starts gating cards on review is stopped and looked
    // at. It can be passed by spelling the same check another way. sessionContent's refusal of a stored scenario
    // marked `reviewed: true` (writtenHere) is about the scenario, not a card, and is written as a schema key.
    for (const file of ['src/ui/session/useSession.ts', 'src/ui/session/sessionContent.ts']) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(src).not.toMatch(/provenance|\.reviewed\b/);
    }
  });
});

describe('a session that cannot open', () => {
  const NOT_FOUND = 'This session could not be found.';
  const UNREADABLE = 'This session could not be opened just now. Nothing has been changed. Try again, or go back to Home.';
  const raw = () => rawTestContent();
  /** The frozen content with one card changed (or, given null, taken out). */
  const withCard = (from: RawContent, id: string, change: ((c: Record<string, unknown>) => Record<string, unknown>) | null): RawContent => ({
    ...from,
    cards: from.cards.flatMap((c) => ((c as { id: string }).id !== id ? [c] : change ? [change(structuredClone(c) as Record<string, unknown>)] : [])),
  });
  type Criterion = { id: string; nudge: string };
  const whyNowCriteria = (c: Record<string, unknown>) => c.criteria as Criterion[];
  /** A written scenario whose second point targets why-now's cost-of-moving, a criterion no bundled scenario targets. */
  const onCostOfMoving = (id: string): Scenario => {
    const w = writtenScenario(id);
    w.points[1] = { ...w.points[1], target: 'cost-of-moving' };
    return w;
  };
  /** An older unfinished session on the bundled seed, and a newer one on `w`. */
  async function twoUnfinished(w: Scenario) {
    await store.saveScenario(w);
    const older = startSession(s, 'guided', 5, 'older');
    const mine = startSession(w, 'guided', 10, 'mine');
    await store.saveSession(older);
    await store.saveSession(mine);
    return { older, mine };
  }
  /** Home on `catalog`: the title Pick up offers (null when there is no Pick up), and a press of it. */
  async function home(catalog: Catalog) {
    const onResume = vi.fn();
    const onStart = vi.fn();
    render(<Home store={store} catalog={catalog} onStart={onStart} onResume={onResume} />);
    await screen.findByRole('button', { name: /Give me a scenario|Do one again/ });
    const button = screen.queryByRole('button', { name: /Pick up where you left off/ });
    const title = button ? button.querySelectorAll('span')[1].textContent : null;
    const pick = async () => {
      await userEvent.click(button!);
      return onResume.mock.calls.at(-1)?.[0] as string | undefined;
    };
    return { title, pick, onStart };
  }
  /** Opens the session on `catalog`, expects `heading` and focus on Back to Home throughout, and returns once it is marked. */
  async function opensTo(catalog: Catalog, id: string, shows: 'missing' | 'unusable') {
    const onExit = vi.fn();
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId={id} onExit={onExit} />);
    const watch = focusWatch();
    if (shows === 'missing') expect(await screen.findByText(NOT_FOUND)).toBeInTheDocument();
    else expect(await screen.findByRole('heading', { name: CARDS_UNUSABLE })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    const back = screen.getByRole('button', { name: 'Back to Home' });
    await waitFor(() => expect(back).toHaveFocus());
    await waitFor(async () => expect((await saved(id)).cannotOpen).toBe(true));
    watch.stop();
    expect(watch.lost).toEqual([]);
    await userEvent.click(back);
    expect(onExit).toHaveBeenCalledTimes(1);
    cleanup();
  }

  test('a session that cannot open is marked, and Home offers the next unfinished one instead', async () => {
    // A label in its point's own question: the index accepts it, so Home offers it; only the full check refuses it.
    const w = writtenScenario('g-label-in-question');
    w.points[0] = { ...w.points[0], question: `${w.points[0].question} ${w.points[0].notices[0].label}` };
    const { older, mine } = await twoUnfinished(w);
    const { catalog } = catalogFromRaw(raw());
    const first = await home(catalog);
    expect(first.title).toBe(w.title);
    expect(await first.pick()).toBe(mine.id);
    cleanup();
    await opensTo(catalog, mine.id, 'missing');
    expect(await saved(mine.id)).toEqual({ ...mine, cannotOpen: true });
    const next = await home(catalog);
    expect(next.title).toBe(s.title);
    expect(await next.pick()).toBe(older.id);
    cleanup();
    // With every unfinished session marked, there is no Pick up, and Give me a scenario starts afresh.
    const olderMarked: SessionState = { ...older, cannotOpen: true };
    await store.saveSession(olderMarked);
    const none = await home(catalog);
    expect(none.title).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Give me a scenario' }));
    expect(none.onStart).toHaveBeenCalledWith(expect.objectContaining({ source: 'seed', scenarioId: s.id }));
  });

  test('a fetch failure does not mark the session', async () => {
    const w = writtenScenario('g-offline');
    const { mine } = await twoUnfinished(w);
    const { catalog } = catalogFromRaw(raw(), async () => {
      throw new Error('offline');
    });
    const user = userEvent.setup();
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId={mine.id} />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await waitFor(() => expect(retry).toHaveFocus());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(await saved(mine.id)).toEqual(mine);
    // A Try again that fails again does not mark it either.
    await user.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect('cannotOpen' in (await saved(mine.id))).toBe(false);
    cleanup();
    // Home goes on offering it.
    expect((await home(catalogFromRaw(raw()).catalog)).title).toBe(w.title);
  });

  test('a stored scenario that cannot be read once shows a way to try again, marks nothing, and opens on the second try', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = { ...writtenScenario('g-flaky'), title: 'Northwind wants the breach cap gone' };
    const { mine } = await twoUnfinished(w);
    const bytes = JSON.stringify(await saved(mine.id));
    const saveSession = vi.spyOn(store, 'saveSession');
    vi.spyOn(store, 'getScenario').mockRejectedValueOnce(new Error('locked'));
    const { catalog } = catalogFromRaw(raw());
    const user = userEvent.setup();
    const onExit = vi.fn();
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId={mine.id} onExit={onExit} />);
    const watch = focusWatch();
    expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
    expect(screen.queryByText(NOT_FOUND)).toBeNull();
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(screen.getByRole('button', { name: 'Back to Home' })).toBeInTheDocument();
    await waitFor(() => expect(retry).toHaveFocus());
    // Given time to mark it, if it were going to.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(JSON.stringify(await saved(mine.id))).toBe(bytes);
    expect('cannotOpen' in (await saved(mine.id))).toBe(false);
    expect(saveSession).not.toHaveBeenCalled();
    // Try again runs the resolution again, and the session opens.
    // Focus never rested on nothing while the screen was up.
    watch.stop();
    expect(watch.lost).toEqual([]);
    await user.click(retry);
    expect(await screen.findByRole('button', { name: 'Done for now' })).toBeInTheDocument();
    expect(screen.queryByText(UNREADABLE)).toBeNull();
    expect('cannotOpen' in (await saved(mine.id))).toBe(false);
    warn.mockRestore();
  });

  test('Back to Home on the could-not-be-opened-just-now screen leaves the session', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { mine } = await twoUnfinished(writtenScenario('g-flaky-back'));
    vi.spyOn(store, 'getScenario').mockRejectedValueOnce(new Error('locked'));
    const onExit = vi.fn();
    render(<SessionView store={store} catalog={catalogFromRaw(raw()).catalog} provider={new ScriptedProvider([])} sessionId={mine.id} onExit={onExit} />);
    expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Home' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('after an unreadable read, a card fetch that fails shows the cards-failed screen and leaves nothing unreadable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { mine } = await twoUnfinished(writtenScenario('g-flaky-offline'));
    vi.spyOn(store, 'getScenario').mockRejectedValueOnce(new Error('locked'));
    let offline = true;
    // A new catalog each time: one holds every card it has fetched once.
    const offlineCatalog = () =>
      catalogFromRaw(raw(), async (file, fallback) => {
        if (offline) throw new Error('offline');
        return fallback(file);
      }).catalog;
    const catalog = offlineCatalog();
    const provider = new ScriptedProvider([]);
    // The hook itself: once the cards-failed screen is up, the earlier unreadable read is over.
    const { result } = renderHook(() => useSession(store, catalog, provider, mine.id));
    await waitFor(() => expect(result.current.unreadable).toBe(true));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.cardsFailed).toBe(true));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.unreadable).toBe(false);
    offline = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.state).not.toBeNull());
    expect(result.current).toMatchObject({ unreadable: false, cardsFailed: false, cardsUnusable: false, missing: false });
    cleanup();

    // On the screen: unreadable, Try again, the cards-failed screen; Try again once online, the session.
    offline = true;
    vi.spyOn(store, 'getScenario').mockRejectedValueOnce(new Error('locked'));
    const user = userEvent.setup();
    render(<SessionView store={store} catalog={offlineCatalog()} provider={provider} sessionId={mine.id} />);
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(CARDS_FAILED)).toBeInTheDocument();
    expect(screen.queryByText(UNREADABLE)).toBeNull();
    offline = false;
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Done for now' })).toBeInTheDocument();
    expect(screen.queryByText(UNREADABLE)).toBeNull();
    expect(screen.queryByText(CARDS_FAILED)).toBeNull();
    warn.mockRestore();
  });

  test('after a failed read Home still offers the session', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = { ...writtenScenario('g-flaky-home'), title: 'Northwind wants the breach cap gone' };
    const { older, mine } = await twoUnfinished(w);
    const { catalog } = catalogFromRaw(raw());
    vi.spyOn(store, 'getScenario').mockRejectedValue(new Error('locked'));
    render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId={mine.id} />);
    expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
    cleanup();
    // The read recovers: Home offers the session that could not be opened, and not the older one.
    vi.mocked(store.getScenario).mockRestore();
    const after = await home(catalog);
    expect(after.title).toBe(w.title);
    expect(await after.pick()).toBe(mine.id);
    expect(await after.pick()).not.toBe(older.id);
    cleanup();
    // While the read still fails, Home passes over what it cannot title (and does not throw) and offers the older one.
    vi.spyOn(store, 'getScenario').mockRejectedValue(new Error('locked'));
    const during = await home(catalog);
    expect(during.title).toBe(s.title);
    expect(await during.pick()).toBe(older.id);
    expect('cannotOpen' in (await saved(mine.id))).toBe(false);
    warn.mockRestore();
  });

  test('a mark is put on the record as it is in the store then, so a newer save in between is kept', async () => {
    const bad = writtenScenario('g-bad-newer');
    bad.points[0] = { ...bad.points[0], target: 'no-such-criterion' };
    await store.saveScenario(bad);
    const before: SessionState = { ...at('analyse', 'guided', 'newer'), scenarioId: bad.id, updatedAt: 42 };
    await store.saveSession(before);
    // Between the session being loaded and the mark's turn, another save changes the record.
    const newer: SessionState = { ...before, draft: 'Hi Dana, a newer save.', updatedAt: 43 };
    const read = store.getScenario.bind(store);
    vi.spyOn(store, 'getScenario').mockImplementation(async (id: string) => {
      await store.saveSession(newer);
      return read(id);
    });
    await opensTo(catalogOf(content), 'newer', 'missing');
    expect(await saved('newer')).toEqual({ ...newer, cannotOpen: true });
    cleanup();
    // A session no longer in the store when the mark's turn comes is not saved back.
    vi.restoreAllMocks();
    const gone: SessionState = { ...at('analyse', 'guided', 'gone'), scenarioId: bad.id };
    await store.saveSession(gone);
    const readSession = store.getSession.bind(store);
    let reads = 0;
    vi.spyOn(store, 'getSession').mockImplementation(async <T,>(id: string) => (++reads === 1 ? readSession<T>(id) : undefined));
    const saveSession = vi.spyOn(store, 'saveSession');
    render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId="gone" />);
    expect(await screen.findByText(NOT_FOUND)).toBeInTheDocument();
    await waitFor(() => expect(reads).toBeGreaterThanOrEqual(2));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(saveSession).not.toHaveBeenCalled();
  });

  test('the mark changes nothing else in the stored session', async () => {
    const bad = writtenScenario('g-bad-mark');
    bad.points[0] = { ...bad.points[0], target: 'no-such-criterion' };
    await store.saveScenario(bad);
    const plan = [{ habit: 'why-now', criterion: 'what-date-is-for', reason: 'Next in the order.' }];
    const before: SessionState = { ...at('analyse', 'guided', 'rich'), scenarioId: bad.id, plan, draft: 'Hi Dana.', updatedAt: 42 };
    await store.saveSession(before);
    const saveSession = vi.spyOn(store, 'saveSession');
    await opensTo(catalogOf(content), 'rich', 'missing');
    expect(saveSession).toHaveBeenCalledTimes(1);
    const after = await saved('rich');
    expect(after).toEqual({ ...before, cannotOpen: true });
    expect(JSON.stringify(after)).toBe(JSON.stringify({ ...before, cannotOpen: true }));
    // Opened again, it shows the same screen and is not saved again.
    render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId="rich" />);
    expect(await screen.findByText(NOT_FOUND)).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(saveSession).toHaveBeenCalledTimes(1);
    cleanup();
    // A marked session whose scenario resolves opens as any other: nothing on the session path reads the mark.
    const markedButFine: SessionState = { ...at('frame', 'guided', 'marked-but-fine'), cannotOpen: true };
    await store.saveSession(markedButFine);
    render(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId="marked-but-fine" />);
    expect(await screen.findByRole('button', { name: 'Done for now' })).toBeInTheDocument();
  });

  test('a written scenario whose card has lost the criterion it targets cannot open, is marked, and is not offered again', async () => {
    const w = onCostOfMoving('g-lost');
    const before = raw();
    expect(loadContent(before).check(w)).toEqual([]);
    const { older, mine } = await twoUnfinished(w);
    // Before the update, Home offers it.
    const old = await home(catalogFromRaw(before).catalog);
    expect(old.title).toBe(w.title);
    expect(await old.pick()).toBe(mine.id);
    cleanup();
    // The cards are exported again, and why-now no longer has cost-of-moving.
    const updated = catalogFromRaw(withCard(before, 'why-now', (c) => ({ ...c, criteria: whyNowCriteria(c).filter((x) => x.id !== 'cost-of-moving') }))).catalog;
    expect(updated.check(w)).not.toEqual([]);
    // Pressed on the Home shown before the update, it opens on the new cards: could not be found, and marked.
    await opensTo(updated, mine.id, 'missing');
    expect(await saved(mine.id)).toEqual({ ...mine, cannotOpen: true });
    const after = await home(updated);
    expect(after.title).toBe(s.title);
    expect(await after.pick()).toBe(older.id);
  });

  test('a written scenario naming a card the catalog no longer has cannot open, is marked, and is not offered again', async () => {
    // Before the update the catalog has a habit card, why-later, that no bundled scenario uses.
    const before = { ...raw(), cards: [...raw().cards, { ...(structuredClone(raw().cards.find((c) => (c as { id: string }).id === 'why-now')) as object), id: 'why-later', name: 'Why later' }] };
    const w = writtenScenario('g-gone');
    w.points[1] = { ...w.points[1], habit: 'why-later' };
    expect(loadContent(before).check(w)).toEqual([]);
    const { older, mine } = await twoUnfinished(w);
    const old = await home(catalogFromRaw(before).catalog);
    expect(old.title).toBe(w.title);
    expect(await old.pick()).toBe(mine.id);
    cleanup();
    // The cards are exported again without why-later.
    const { catalog: updated, fetched } = catalogFromRaw(raw());
    // Its check failure, not a fetch failure: the second screen, with no Try again, and nothing was fetched for it.
    await opensTo(updated, mine.id, 'unusable');
    expect(fetched).not.toContain('why-later.json');
    expect(await saved(mine.id)).toEqual({ ...mine, cannotOpen: true });
    const after = await home(updated);
    expect(after.title).toBe(s.title);
    expect(await after.pick()).toBe(older.id);
  });

  test('a written scenario whose label now sits inside its card’s nudge cannot open, is marked, and is not offered again', async () => {
    const w = onCostOfMoving('g-nudge');
    const label = w.points[1].notices[0].label;
    const before = raw();
    expect(loadContent(before).check(w)).toEqual([]);
    const { older, mine } = await twoUnfinished(w);
    // The cards are exported again, and cost-of-moving's nudge now holds the label.
    const after = withCard(before, 'why-now', (c) => ({
      ...c,
      criteria: whyNowCriteria(c).map((x) => (x.id === 'cost-of-moving' ? { ...x, nudge: `${x.nudge} ${label}.` } : x)),
    }));
    const { catalog: updated } = catalogFromRaw(after);
    // The index alone accepts it, so Home still offers it; only the full check on the loaded cards refuses it.
    expect(updated.check(w)).toEqual([]);
    expect(loadContent(after).check(w)).not.toEqual([]);
    const offered = await home(updated);
    expect(offered.title).toBe(w.title);
    expect(await offered.pick()).toBe(mine.id);
    cleanup();
    await opensTo(updated, mine.id, 'missing');
    expect(await saved(mine.id)).toEqual({ ...mine, cannotOpen: true });
    const next = await home(updated);
    expect(next.title).toBe(s.title);
    expect(await next.pick()).toBe(older.id);
  });
});
