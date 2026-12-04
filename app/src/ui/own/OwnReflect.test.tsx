// A whole session on the learner's own scenario, through the real session screen on a scripted provider: Frame,
// Analyze, Advise and Reflect under the own-scenario rules; what each model call carries; what the page shows and
// never shows; and Reflect's lists and its one hypothetical exchange.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { FEEDBACK_HEAD } from '@/engine/generate';
import { BRINGS_IN_PLACEHOLDER, OWN_RULES } from '@/engine/own/read';
import { criterionOf, ownAt, ownContent, ownScenario, PLACEHOLDER_TEXT, PLAN, READ, V, withOwn } from '@/engine/own/own-test-kit';
import { OWN_LINE, OWN_READER_LINE } from '@/engine/own/stages';
import type { HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import { MAX_REASKS } from '@/provider/retry';
import { openStore } from '@/store/db';
import { failMessage } from '@/ui/failures';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { OWN_ADVISE_HEADING, OWN_DRAFT_LABEL } from '@/ui/session/AdviseStage';
import { at, content as writtenContent, freshStore, mount, narrativeSettled, s as writtenS, saved, send, store } from '@/ui/session/session-test-kit';
import { ENDING_TEXT } from '@/engine/ladder';
import { ownSessionPlaced, PLACED_ACKS, PLACED_REASONS } from '@/engine/fixtures/own-session-placed';
import { rungsShown } from '@/ui/session/read/rung-test-kit';
import { panelRows } from '@/ui/session/read/view';
import { readBackRows } from '@/engine/readback';
import { ownDestinationLine, OWN_SENT_LINE, SessionView } from '@/ui/session/SessionView';
import { FINISH_WAIT_MS } from '@/ui/session/useSession';
import {
  COUNSEL_HEADING, FIND_OUT_HEADING, HYPOTHETICAL_HEADING, HYPOTHETICAL_LABEL, NO_NOTE_LINE, RAISED_HEADING,
} from './OwnReflect';

const readOf = (shown: boolean, quote = ''): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [{ shown, quote }], gap: shown ? 'none' : 'missing_idea', touched: [] },
});
const ACK1 = 'You named support and finance as the ones who carry the exit.';
const ACK3 = 'You offered a way out with a condition the customer can meet.';
const FOLLOW = 'What would the teams who keep working with this customer need from you?';
const NOTE = 'The draft leads with the ask and stays short, which suits a client; it could use what you know about who signed.';
const VARIANT_NOTE = 'The change bears on your question about who signed, and on who else is affected by the exit.';
const NARRATIVE = 'Your answers were strongest on who carries the exit.';
const HIT1 = 'Support and finance carry the cost after the exit.';
const HIT3 = 'Yes, if the customer pays the remaining months.';
const DRAFT = 'Short answer: not yet. I need to know who signed before we agree.';
const REPLY = 'I would ask whether the new vendor changes the timing.';

const script = (): ScriptEntry[] => [
  readOf(false),
  { purpose: 'follow_up', reply: FOLLOW },
  readOf(true, 'Support and finance carry'),
  { purpose: 'acknowledge', reply: ACK1 },
  readOf(true, 'Yes, if the customer pays'),
  { purpose: 'acknowledge', reply: ACK3 },
  { purpose: 'draft_note', reply: { note: NOTE } },
  { purpose: 'reflect_narrative', reply: NARRATIVE },
  { purpose: 'variant', reply: { note: VARIANT_NOTE } },
];

const button = (name: string | RegExp) => screen.getByRole('button', { name });

/**
 * Drives an own session on `s` from Frame through Reflect's hypothetical: a question with what is known and one to find
 * out; point 1 a miss, a worded follow-up, then a credit; point 2 "I'm not sure" three times (nudge, smaller step,
 * reveal); point 3 a credit; a draft to a client; the narrative; the hypothetical's reply. `onScreen` runs at each stage.
 */
async function driveOwn(s: Scenario = ownScenario(), entries: ScriptEntry[] = script(), onScreen: (stage: string) => void = () => {}) {
  await store.saveScenario(s);
  const { user, provider, onExit } = await mount(ownAt('frame', s), entries);

  // Frame.
  onScreen('frame');
  await user.type(screen.getByRole('textbox', { name: 'Your question' }), 'Who signed the order form?');
  await user.type(screen.getByRole('textbox', { name: 'What you know' }), 'The sales lead did.');
  await user.click(button('Save what I know'));
  await user.type(screen.getByRole('textbox', { name: 'Your question' }), 'When does the quarter close?');
  await user.click(button("I'd need to find out"));
  await waitFor(async () => expect((await saved()).asked).toHaveLength(2));
  expect(provider.calls).toEqual([]);
  await user.click(button("I'm ready"));

  // Point 1: a miss, the worded follow-up, then a credit.
  expect(await screen.findByText(PLAN.p1.question)).toBeInTheDocument();
  onScreen('analyse');
  await send(user, 'We could let them out.');
  expect(await within(await screen.findByRole('region', { name: "The mentor's read" })).findByText('0 of 1 found')).toBeInTheDocument();
  // The rule of the mentor's read: while the point is open its label is not shown.
  expect(screen.queryByText(PLAN.p1.label)).toBeNull();
  await send(user, HIT1);
  expect(await screen.findByText(ACK1)).toBeInTheDocument();
  await user.click(button('Next'));

  // Point 2: shown, with the help climbing the card's own lines.
  expect(await screen.findByText(PLAN.p2.question)).toBeInTheDocument();
  for (let i = 0; i < 3; i++) await user.click(button("I'm not sure"));
  await user.click(button('Next'));

  // Point 3: a credit.
  expect(await screen.findByText(PLAN.p3.question)).toBeInTheDocument();
  await send(user, HIT3);
  expect(await screen.findByText(ACK3)).toBeInTheDocument();
  await user.click(button('Next'));

  // Advise: to a client.
  expect(await screen.findByRole('heading', { name: OWN_ADVISE_HEADING })).toBeInTheDocument();
  onScreen('advise');
  expect(screen.getByRole('radio', { name: 'A business colleague' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'A client' }));
  await user.type(screen.getByRole('textbox', { name: OWN_DRAFT_LABEL }), DRAFT);
  await user.click(button('Send'));
  expect(await screen.findByText(NOTE)).toBeInTheDocument();
  await user.click(button('Continue'));

  // Reflect.
  expect(await screen.findByRole('heading', { name: RAISED_HEADING })).toBeInTheDocument();
  await narrativeSettled();
  onScreen('reflect');
  await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
  await user.click(button('Send'));
  return { user, provider, onExit };
}

beforeEach(async () => {
  await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

describe('a whole own session', () => {
  test('every model call in an own session carries the own-scenario rules', async () => {
    const { provider } = await driveOwn();
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    // A miss, a follow-up, a credit, a draft, a narrative and the hypothetical: every kind of call was made.
    expect(new Set(provider.calls.map((c) => c.purpose))).toEqual(new Set(['read_answer', 'follow_up', 'acknowledge', 'draft_note', 'reflect_narrative', 'variant']));
    expect(provider.calls).toHaveLength(9);
    for (const c of provider.calls) expect(c.system, c.purpose).toContain(OWN_RULES);
    // The reader is told to judge the habit, not the law, every time it reads.
    for (const c of provider.calls.filter((x) => x.purpose === 'read_answer')) expect(c.system).toContain(OWN_READER_LINE);
    // The restated situation stands where a seed's ask goes; no prompt carries an empty ask line.
    for (const c of provider.calls) expect(c.user, c.purpose).not.toMatch(/\(\) asks:/);
  });

  test("the narrative of an own session shows only the sentences the device check accepts", async () => {
    const verdict = 'You are right about the fee, and Priya Raman agrees.';
    const entries = script().map((e) => (e.purpose === 'reflect_narrative' ? { ...e, reply: `${NARRATIVE} ${verdict}` } : e));
    await driveOwn(ownScenario(), entries);
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    const log = screen.getByRole('log', { name: 'The mentor on this session' });
    expect(log).toHaveTextContent(NARRATIVE);
    expect(log).not.toHaveTextContent(/right about the fee|Priya/);
    expect((await saved()).narrative).toBe(NARRATIVE);
  });

  test('a narrative of which nothing survives is not shown, and no heading stands in its place: the end of an own session', async () => {
    const bad = { purpose: 'reflect_narrative' as const, reply: 'It shows the habit of weighing who carries the cost.' };
    const entries = script().flatMap((e) => (e.purpose === 'reflect_narrative' ? [bad, bad] : [e]));
    const { provider } = await driveOwn(ownScenario(), entries);
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    // Asked once, and once more; nothing survived either time.
    expect(provider.calls.filter((c) => c.purpose === 'reflect_narrative')).toHaveLength(2);
    expect(provider.calls.filter((c) => c.purpose === 'reflect_narrative')[1].user).toContain(
      "names a habit by a name that is not one of this session's; name a habit only by its name here, or name none",
    );
    expect(screen.queryByRole('log', { name: 'The mentor on this session' })).toBeNull();
    expect(screen.queryByText(/weighing who carries/)).toBeNull();
    expect((await saved()).narrative).toBeNull();
  });

  test('no prompt of an own session asks what was right: no instruction to say what was right, to correct, or not to call an answer right', async () => {
    // A miss on a misconception gap, so the follow-up's correcting rule would show if it were there.
    const entries = script().map((e, i) => (i === 0 ? { ...e, reply: { ...(e.reply as object), gap: 'misconception' } } : e));
    const { provider } = await driveOwn(ownScenario(), entries);
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    expect(provider.calls).toHaveLength(9);
    for (const c of provider.calls) {
      expect(c.system, c.purpose).toContain(OWN_RULES);
      // OWN_RULES and the reader's line (T26-h) are the fixed copy that forbids judging the law; they say "is right"
      // only to forbid it, so the check reads what is left once they are taken out.
      const rest = `${c.system}\n${c.user}`.split(OWN_RULES).join('').split(OWN_READER_LINE).join('');
      expect(rest, c.purpose).not.toMatch(/was right|got right|is right|correct it|call an answer right/i);
    }
    expect(provider.calls.find((c) => c.purpose === 'acknowledge')!.system).toMatch(/what the answer shows of the habit, in the learner's own words/);
    expect(provider.calls.find((c) => c.purpose === 'follow_up')!.system).toMatch(/Do not correct the answer/);
  });

  test('no prompt of an own session holds an answer key', async () => {
    const keyed = ownScenario('guided', {
      advise: { audience: 'business colleague', good_points: ['KEY-GOOD-POINT'] },
      variant: { changed_fact: 'KEY-CHANGED-FACT', still_holds: false, why: 'KEY-WHY' },
    });
    const { provider } = await driveOwn(keyed);
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    const sent = provider.calls.map((c) => `${c.system}\n${c.user}`).join('\n');
    expect(sent).not.toMatch(/KEY-|still holds|no longer holds|A good reply would|matters most/);
    // The hypothetical sent is the reading's, never the stored variant's.
    expect(provider.calls.find((c) => c.purpose === 'variant')!.user).toContain(READ.hypothetical);
    // Nor does the page show any of it.
    expect(document.body.textContent).not.toMatch(/KEY-/);
  });

  test("what the learner types later is sent only where it is used: what they know goes with the draft note alone", async () => {
    const { provider } = await driveOwn();
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    const by = (purpose: string) => provider.calls.filter((c) => c.purpose === purpose).map((c) => c.user).join('\n');
    expect(by('draft_note')).toContain('The sales lead did.');
    expect(by('draft_note')).toContain(DRAFT);
    for (const p of ['read_answer', 'follow_up', 'acknowledge', 'reflect_narrative', 'variant']) expect(by(p), p).not.toContain('The sales lead did.');
    expect(by('variant')).toContain(REPLY);
    expect(by('variant')).toContain('Who signed the order form?');
    for (const p of ['read_answer', 'follow_up', 'acknowledge', 'draft_note', 'reflect_narrative']) expect(by(p), p).not.toContain(REPLY);
    // The draft note is written for the audience the learner chose.
    expect(provider.calls.find((c) => c.purpose === 'draft_note')!.system).toContain('a client');
    expect((await saved()).audience).toBe('client');
  });

  test('an own session shows its acknowledgement under "Where it showed", never "What you got right"', async () => {
    const seen: string[] = [];
    await driveOwn(ownScenario(), script(), () => seen.push(document.body.textContent ?? ''));
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    seen.push(document.body.textContent ?? '');
    expect(seen.join('\n')).not.toContain('What you got right');
    const table = screen.getByRole('table', { name: 'Your session, read back' });
    await userEvent.setup().click(within(table).getAllByRole('button', { name: /Show the read for/ })[0]);
    expect(screen.getByRole('region', { name: 'Where it showed' })).toHaveTextContent(ACK1);
  });

  test('in Analyze, the read card of an own session shows the acknowledgement under "Where it showed"', async () => {
    await store.saveScenario(ownScenario());
    const { user } = await mount(ownAt('analyse'), [readOf(true, 'Support and finance carry'), { purpose: 'acknowledge', reply: ACK1 }]);
    await send(user, HIT1);
    expect(await screen.findByRole('region', { name: 'Where it showed' })).toHaveTextContent(ACK1);
    expect(screen.queryByText('What you got right')).toBeNull();
  });

  test('a written session keeps "What you got right"', async () => {
    const { user } = await mount(at('analyse'), [
      { purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: 'Support takes the first' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'competent' } },
      { purpose: 'acknowledge', reply: 'You named support.' },
    ]);
    await send(user, 'Support takes the first call and finance pays.');
    expect(await screen.findByRole('region', { name: 'What you got right' })).toHaveTextContent('You named support.');
    expect(screen.queryByText('Where it showed')).toBeNull();
  });

  test('none of what an own session showed before its stages existed appears', async () => {
    const seen: string[] = [];
    await driveOwn(ownScenario(), script(), () => seen.push(document.body.textContent ?? ''));
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    seen.push(document.body.textContent ?? '');
    const page = seen.join('\n');
    expect(page).not.toContain('Write back to .');
    expect(page).not.toMatch(/Would your answer to\s+still hold/);
    expect(page).not.toContain('Nothing found in Frame this time.');
    expect(page).not.toContain('What you asked, and what mattered here');
    expect(page).not.toContain('Did it matter');
    expect(page).not.toContain("The scenario had nothing on this");
    expect(page).not.toContain('not available in this build');
    expect(screen.queryByRole('table', { name: 'What you asked, and what mattered here' })).toBeNull();
  });

  test('the header says, in every stage of an own session, that what is written is sent as it is written, beside the destination', async () => {
    const lines: string[] = [];
    await driveOwn(ownScenario(), script(), (stage) => {
      const line = document.querySelector('[data-own-sent]');
      lines.push(`${stage}: ${line?.textContent ?? ''}`);
    });
    const expected = `${ownDestinationLine({ id: 'scripted', model: 'scripted' })} ${OWN_SENT_LINE}`;
    expect(lines).toEqual(['frame', 'analyse', 'advise', 'reflect'].map((s) => `${s}: ${expected}`));
  });

  test("the session's line about what is sent no longer mentions a check", async () => {
    await store.saveScenario(ownScenario());
    await mount(ownAt('frame'), []);
    const line = document.querySelector('[data-own-sent]')!.textContent;
    // Character for character: the line as it was, without its last sentence.
    expect(OWN_SENT_LINE).toBe(
      'What you write in this session is sent to the provider when you send it. Your Frame questions, and what you said you know, are sent later with your draft or your reply to the hypothetical.',
    );
    expect(line).toBe(`${ownDestinationLine({ id: 'scripted', model: 'scripted' })} ${OWN_SENT_LINE}`);
    expect(line).not.toMatch(/check|names|first text/i);
    expect(document.body.textContent).not.toMatch(/check for names|ran only on your first text/i);
  });

  test('a session that is not an own session never shows that line', async () => {
    for (const stage of ['frame', 'analyse', 'advise', 'reflect'] as const) {
      const scriptFor = stage === 'reflect' ? [{ purpose: 'reflect_narrative' as const, reply: NARRATIVE }] : [];
      const { view } = await mount(at(stage), scriptFor);
      expect(document.querySelector('[data-own-sent]'), stage).toBeNull();
      expect(document.body.textContent, stage).not.toContain(OWN_SENT_LINE);
      view.unmount();
    }
  });

  test("a reveal in an own session is the lead line and the card's reasoning, and the read card says a model wrote its questions", async () => {
    await store.saveScenario(ownScenario());
    const { user } = await mount(ownAt('analyse'), []);
    for (let i = 0; i < 3; i++) await user.click(button("I'm not sure"));
    const lead = await screen.findByText(/Here is how an experienced counsel reasons at a point like this\./);
    expect(lead.textContent).toBe(`Here is how an experienced counsel reasons at a point like this.\n\n${criterionOf(0).reasoning}`);
    const card = screen.getByRole('region', { name: "The mentor's read" });
    expect(within(card).getByText(OWN_LINE)).toBeInTheDocument();
    // The reasoning row (a teaching card) has no scenario's answer to give on an own scenario.
    await user.click(within(card).getByRole('button', { name: /The reasoning behind this question/ }));
    expect(within(card).getByText('What this point practices')).toBeInTheDocument();
    expect(within(card).queryByText("The scenario's answer")).toBeNull();
  });

  test('an own session moves the habit map as any session does', async () => {
    const { user, onExit } = await driveOwn();
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'What moved on your map' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Done for now' }).at(-1)!);
    await waitFor(() => expect(onExit).toHaveBeenCalled());
    const habits = await store.getHabits<HabitRecord>();
    const s = ownScenario();
    for (const p of s.points) {
      const h = habits.find((x) => x.habit === p.habit)!;
      expect(h.evidence.some((e) => e.sessionId === 'sess' && e.scenarioId === s.id)).toBe(true);
    }
    expect(habits.find((x) => x.habit === s.points[0].habit)!.evidence[0]).toMatchObject({ outcome: 'with_help', quote: HIT1 });
    expect(habits.find((x) => x.habit === s.points[1].habit)!.evidence[0]).toMatchObject({ outcome: 'shown' });
    expect((await saved()).stage).toBe('done');
  });
});

describe('an own session places an answer on no rung (the lead, 2026-11-23: "No rung, reasoning only")', () => {
  const LADDER = 'Where this answer sits for this habit';
  const readBackTable = () => screen.getByRole('table', { name: 'Your session, read back' });
  /** Opens every row's read in Reflect's table and gives back each opened read card. */
  async function openEveryRead(user = userEvent.setup()): Promise<HTMLElement[]> {
    for (const b of within(readBackTable()).getAllByRole('button', { name: /^Show the read for / })) await user.click(b);
    return screen.getAllByRole('region', { name: /^The mentor's read for / });
  }
  /** A read card holds no ladder: no list named by its heading, no heading, no rung marked, no "Not placed". */
  function expectNoLadder(card: HTMLElement, label: string) {
    expect(within(card).queryByRole('list', { name: LADDER }), label).toBeNull();
    expect(card.textContent, label).not.toContain(LADDER);
    expect(card.querySelector('li[aria-current]'), label).toBeNull();
    expect(card.textContent, label).not.toContain('Not placed');
    expect(rungsShown(card), label).toEqual([]);
  }

  test("an own session's read card has no ladder, in Analyze and in the read-back", async () => {
    // Analyze: a credited point, closed; then a point shown after "I'm not sure" three times.
    await store.saveScenario(ownScenario());
    const { user, view } = await mount(ownAt('analyse'), [readOf(true, 'Support and finance carry'), { purpose: 'acknowledge', reply: ACK1 }]);
    await send(user, HIT1);
    expect(await screen.findByText(ACK1)).toBeInTheDocument();
    let card = screen.getByRole('region', { name: "The mentor's read" });
    // The card is closed and drawn (its checklist and "What an expert adds"): only the ladder is not there.
    expect(within(card).getByRole('list', { name: 'What this answer showed' })).toBeInTheDocument();
    expect(within(card).getByRole('region', { name: 'What an expert adds' })).toBeInTheDocument();
    expectNoLadder(card, 'Analyze, credited');
    await user.click(button('Next'));
    expect(await screen.findByText(PLAN.p2.question)).toBeInTheDocument();
    for (let i = 0; i < 3; i++) await user.click(button("I'm not sure"));
    await screen.findByText(/Here is how an experienced counsel reasons at a point like this\./);
    card = screen.getByRole('region', { name: "The mentor's read" });
    expect(within(card).getByRole('button', { name: 'The reasoning behind this question' })).toBeInTheDocument();
    expectNoLadder(card, 'Analyze, shown');
    view.unmount();

    // The read-back: every row's read, opened.
    await freshStore();
    await driveOwn();
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    const cards = await openEveryRead();
    expect(cards).toHaveLength(3);
    for (const [i, c] of cards.entries()) expectNoLadder(c, `read-back, point ${i + 1}`);
  });

  test("no rung's name is on the page in an own session, at any stage", async () => {
    // Every text the page draws, from Frame to the read-back with every read opened, is searched as it is drawn.
    const hits: string[] = [];
    const observer = new MutationObserver(() => hits.push(...rungsShown(document.body)));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    const stages: string[] = [];
    try {
      await driveOwn(ownScenario(), script(), (stage) => {
        stages.push(stage);
        hits.push(...rungsShown(document.body));
      });
      expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
      // Reflect's table row shows the learner's own words for a credited point and the practice line for a shown one.
      const rows = within(readBackTable()).getAllByRole('row').filter((r) => within(r).queryByRole('rowheader'));
      expect(rows).toHaveLength(3);
      expect(rows[0]).toHaveTextContent('Support and finance carry');
      expect(rows[1]).toHaveTextContent('Open to practice again');
      expect(rows[2]).toHaveTextContent('Yes, if the customer pays');
      // The words the cells show are the learner's own, as typed on those points and stored.
      const typed = (await saved()).points.flatMap((pt) => pt.turns.filter((x) => x.role === 'learner').map((x) => x.text)).join('\n');
      for (const [i, quote] of [[0, 'Support and finance carry'], [2, 'Yes, if the customer pays']] as const) {
        expect(rows[i].textContent).toContain(quote);
        expect(typed).toContain(quote);
      }
      await openEveryRead();
      hits.push(...rungsShown(document.body));
    } finally {
      observer.disconnect();
    }
    expect(stages).toEqual(['frame', 'analyse', 'advise', 'reflect']);
    expect(hits).toEqual([]);
    // The read is not weakened: every tick is backed by the learner's own words, nothing is placed, and no number shows
    // but the found count.
    const st = await saved();
    st.points.forEach((p) => {
      for (const f of p.read?.found ?? []) if (f) expect(HIT1 + HIT3).toContain(f.text);
    });
    for (const p of st.points) expect(p.read == null || (p.read.placement === null && p.read.reason === null)).toBe(true);
    expect(document.body.textContent).not.toMatch(/%|\bscore|\brank|\bstreak/i);
  });

  /** Column headers, and each row's header and cells, as a screen reader is given them. */
  function tableShape(table: HTMLElement) {
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    const body = within(table).getAllByRole('rowgroup')[1];
    const rows = within(body).getAllByRole('row', { hidden: true });
    return {
      headers,
      // A point's row: its header and its cells. Its read's row: one cell spanning every column.
      points: rows.filter((r) => within(r).queryByRole('rowheader', { hidden: true })).map((r) => r.querySelectorAll('[role=rowheader],[role=cell]').length),
      reads: rows.filter((r) => !within(r).queryByRole('rowheader', { hidden: true })).map((r) => [...r.querySelectorAll('td')].map((td) => td.colSpan)),
    };
  }

  test("Reflect's table has no column for the rung in an own session and has it in a written one", async () => {
    await store.saveScenario(ownScenario());
    const own = await mount(ownAt('reflect'), [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    const ownShape = tableShape(readBackTable());
    expect(ownShape.headers).toEqual(['Habit', 'How it ended', 'In your words']);
    // Every row has as many cells as there are column headers, and each read's row spans them all.
    expect(ownShape.points).toEqual([3, 3, 3]);
    expect(ownShape.reads).toEqual([[3], [3], [3]]);
    expect(rungsShown(readBackTable())).toEqual([]);
    // How each point went, and the line a shown point has always had, stay.
    expect(within(readBackTable()).getAllByText('Shown')).toHaveLength(3);
    expect(within(readBackTable()).getAllByText('Open to practice again')).toHaveLength(3);
    own.view.unmount();

    const written = await mount(at('reflect', 'guided', 'written'), [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    const writtenShape = tableShape(readBackTable());
    expect(writtenShape.headers).toEqual(['Habit', 'How it ended', 'This answer', 'In your words']);
    expect(writtenShape.points).toEqual([4, 4, 4]);
    expect(writtenShape.reads).toEqual([[4], [4], [4]]);
    expect(within(readBackTable()).getAllByText('Not placed')).toHaveLength(3);
    written.view.unmount();
  });

  test('an own session stored with a placement and a sentence shows neither', async () => {
    const s = ownScenario();
    await store.saveScenario(s);
    // Analyze, the placed point closed and current: the panel and the read card.
    const atAnalyse = ownSessionPlaced('analyse', s, ownAt('analyse', s));
    expect(atAnalyse.points[0].read).toMatchObject({ placement: 'expert', reason: PLACED_REASONS[0] });
    const a = await mount(atAnalyse);
    const card = screen.getByRole('region', { name: "The mentor's read" });
    expect(within(card).getByRole('region', { name: 'Where it showed' })).toHaveTextContent(PLACED_ACKS[0]);
    expectNoLadder(card, 'Analyze');
    expect(document.body.textContent).not.toContain(PLACED_REASONS[0]);
    const panel = screen.getByRole('list', { name: 'This session' });
    expect(within(panel).getAllByRole('listitem')[0]).toHaveTextContent(new RegExp(`${ENDING_TEXT.unaided}$`));
    expect(rungsShown(document.body)).toEqual([]);
    a.view.unmount();

    // Reflect: the table and every opened read.
    const atReflect = ownSessionPlaced('reflect', s, ownAt('reflect', s, 'placed'));
    expect(atReflect.points.map((p) => p.read?.placement ?? null)).toEqual(['expert', null, 'competent']);
    // The rows the table is built from carry no rung either.
    expect(readBackRows(atReflect, withOwn(s)).map((r) => r.rung)).toEqual([null, null, null]);
    await mount(atReflect, [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    const rows = within(readBackTable()).getAllByRole('row').filter((r) => within(r).queryByRole('rowheader'));
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual([ENDING_TEXT.unaided, ENDING_TEXT.shown, ENDING_TEXT.with_help].map((e) => `How it ended${e}`));
    const cards = await openEveryRead();
    expect(cards).toHaveLength(3);
    for (const [i, c] of cards.entries()) expectNoLadder(c, `point ${i + 1}`);
    for (const reason of PLACED_REASONS) expect(document.body.textContent).not.toContain(reason);
    expect(rungsShown(document.body)).toEqual([]);
    // Nothing is removed from or rewritten in the stored session.
    expect((await saved('placed')).points.map((p) => [p.read?.placement ?? null, p.read?.reason ?? null])).toEqual([
      ['expert', PLACED_REASONS[0]],
      [null, null],
      ['competent', PLACED_REASONS[1]],
    ]);
  });

  test('"What an expert adds" and the reasoning row are what they were', async () => {
    /** The sections of an own read card that stay, as text: the checklist, Where it showed, What an expert adds, the opened reasoning row. */
    async function stays(card: HTMLElement) {
      const reasoning = within(card).getByRole('button', { name: 'The reasoning behind this question' });
      if (reasoning.getAttribute('aria-expanded') !== 'true') await userEvent.setup().click(reasoning);
      return {
        checklist: within(card).getByRole('list', { name: 'What this answer showed' }).textContent,
        count: within(card).getByText(/ of \d+ found$/).textContent,
        showed: within(card).getByRole('region', { name: 'Where it showed' }).textContent,
        adds: within(card).getByRole('region', { name: 'What an expert adds' }).textContent,
        reasoning: reasoning.parentElement!.textContent,
      };
    }
    await store.saveScenario(ownScenario());
    const { user, view } = await mount(ownAt('analyse'), [readOf(true, 'Support and finance carry'), { purpose: 'acknowledge', reply: ACK1 }]);
    await send(user, HIT1);
    expect(await screen.findByText(ACK1)).toBeInTheDocument();
    const analyse = await stays(screen.getByRole('region', { name: "The mentor's read" }));
    expect(analyse).toMatchInlineSnapshot(`
      {
        "adds": "What an expert addsAn experienced counsel pictures the term being used, not just agreed. Sales is paid for the signature; support, finance and engineering are paid for the aftermath. Asking who is on the receiving end of the first bad day finds the people whose view the deal team has not heard.From the habit card Who else is affected. Draft, not yet reviewed by an expert.",
        "checklist": "1Named those who live with the exitSupport and finance carry",
        "count": "1 of 1 found",
        "reasoning": "The reasoning behind this questionHideWhat this point practicesNames the teams who deal with the consequences after the deal closes, not only the people who negotiated it.Key ideasThe people in the negotiation are rarely the only people who carry the result.A promise made at signing is kept, or broken, by teams who were not in the room.Follow a problem from the first phone call to the person who pays for it.PitfallsYou answer only to the person who sent the request.Write down two other people who will touch this term after signing, before you reply.",
        "showed": "Where it showedYou named support and finance as the ones who carry the exit.",
      }
    `);
    view.unmount();

    // The same point's read, opened in the read-back of a whole session, is the same.
    await freshStore();
    await driveOwn();
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    const [first] = await openEveryRead();
    expect(await stays(first)).toEqual({ ...analyse, checklist: expect.any(String) });
    expect((await stays(first)).checklist).toBe(analyse.checklist);
  });

  test("a written session's read card, panel and table are what they were", async () => {
    // A written scenario at Reflect with a read on every point: placed Expert unaided; shown; placed Expert after a
    // nudge (capped at Competent). Pinned before an own session lost its ladder.
    const A = ['Support takes the first call and finance pays.', 'Their quarter closes on Friday.', 'Yes, if the breach cap is a stated, higher number.'];
    const whole = (answer: number, text: string) => ({ answer, start: 0, end: text.length, text });
    const q = (i: number) => ({ role: 'mentor' as const, text: writtenS.points[i].question, kind: 'question' as const });
    const st: SessionState = {
      ...at('reflect', 'guided', 'writtenpin'),
      points: [
        {
          followUps: 0, help: [], outcome: 'unaided', done: true, pending: false,
          turns: [q(0), { role: 'learner', text: A[0] }, { role: 'mentor', text: 'You named support.', kind: 'acknowledge' }],
          read: { found: [whole(0, A[0]), null, null], placement: 'expert', reason: 'A sentence on why.', dropped: 0 },
        },
        {
          followUps: 2, help: ['nudge', 'smaller'], outcome: 'shown', done: true, pending: false,
          turns: [q(1), { role: 'learner', text: A[1] }, { role: 'mentor', text: writtenS.points[1].reveal, kind: 'reveal' }],
          read: { found: [null, null, null], placement: null, reason: null, dropped: 0 },
        },
        {
          followUps: 1, help: ['nudge'], outcome: 'with_help', done: true, pending: false,
          turns: [q(2), { role: 'learner', text: A[2] }, { role: 'mentor', text: 'You named a condition.', kind: 'acknowledge' }],
          read: { found: [whole(0, A[2]), whole(0, A[2]), null], placement: 'expert', reason: null, dropped: 0 },
        },
      ],
    };
    expect(panelRows({ ...st, stage: 'analyse', current: 2 }, writtenContent).map((r) => r.status)).toMatchInlineSnapshot(`
      [
        "Found unaided · Expert",
        "Shown · Open to practice again",
        "Found with help · Competent",
      ]
    `);
    await mount(st, [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    const table = readBackTable();
    expect(within(table).getAllByRole('row').map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent))).toMatchInlineSnapshot(`
      [
        [
          "Habit",
          "How it ended",
          "This answer",
          "In your words",
        ],
        [
          "HabitWho else is affected",
          "How it endedFound unaided",
          "This answerExpert",
          "In your wordsSupport takes the first call and finance pays.The read",
        ],
        [
          "HabitWhy now",
          "How it endedShown",
          "This answerNot placed",
          "In your wordsOpen to practice againThe read",
        ],
        [
          "HabitOffer a yes-if",
          "How it endedFound with help",
          "This answerCompetent",
          "In your wordsYes, if the breach cap is a stated, higher number.The read",
        ],
      ]
    `);
    const cards = await openEveryRead();
    const texts: string[] = [];
    for (const c of cards) {
      const reasoning = within(c).queryByRole('button', { name: 'The reasoning behind this question' });
      if (reasoning) await userEvent.setup().click(reasoning);
      texts.push(c.textContent ?? '');
    }
    expect(texts).toMatchInlineSnapshot(`
      [
        "The mentor's read1 of 3 found1Named support and finance as the teams who carry itSupport takes the first call and finance pays.Saw that neither team has seen the termNot yetSaw that Dana is paid for the signature, not the aftermathNot yetWhat you got rightYou named support.Where this answer sits for this habitNoviceAnswers the person asking, and checks the contract text.CompetentLists the other teams affected when prompted.ExpertThis answerMaps the first call, the cost and the decision-maker before anyone asks, and says so in plain words.A sentence on why.What an expert addsAn experienced counsel pictures the term being used, not just agreed. Sales is paid for the signature; support, finance and engineering are paid for the aftermath. Asking who is on the receiving end of the first bad day finds the people whose view the deal team has not heard.From the habit card Who else is affected. Draft, not yet reviewed by an expert.The reasoning behind this questionHideWhat this point practicesNames the teams who deal with the consequences after the deal closes, not only the people who negotiated it.The scenario's answerSupport and finance carry this term after the sale closes. Support takes the first call from Northwind after a breach, and finance carries the cost. Neither has seen the request, and Dana is paid for the signature, not the aftermath. Asking who gets the first phone call finds them.Key ideasThe people in the negotiation are rarely the only people who carry the result.A promise made at signing is kept, or broken, by teams who were not in the room.Follow a problem from the first phone call to the person who pays for it.PitfallsYou answer only to the person who sent the request.Write down two other people who will touch this term after signing, before you reply.This is the AI mentor's reading of your answer.",
        "The mentor's read0 of 3 foundTied Friday to the quarter endShown to youTold Dana's date apart from a date Northwind needsShown to youSaw that a short question to Dana would settle itShown to youWhere this answer sits for this habitNoviceTakes the deadline as given and works to it.CompetentAsks why the date matters when it feels tight.ExpertLearns the reason, weighs the cost of moving it and tells the business plainly what each choice costs.Not placed. Open to practice again.The reasoning behind this questionHideWhat this point practicesAsks what the deadline is attached to, such as a quarter end, a launch or a budget cycle.The scenario's answerFriday is Dana's quarter end, and the deal moves to next quarter if it slips. That is a cost to Dana's target. It is not a legal deadline, and nothing in Northwind's position says they need Friday. Knowing that tells you how much weight the date deserves.Key ideasDeadlines are often real for one side and soft for the other.A date has a reason behind it, and the reason tells you how firm it is.Pressure is a fact about the deal, not a reason to skip your questions.PitfallsYou hurry because the email says urgent.Ask what the date is attached to before you change how you review.This is the AI mentor's reading of your answer.",
        "The mentor's read2 of 3 found1Named a condition for agreeingYes, if the breach cap is a stated, higher number.2Kept the cap a stated numberYes, if the breach cap is a stated, higher number.Gave Dana something she can take to Northwind todayNot yetWhat you got rightYou named a condition.Where this answer sits for this habitNoviceSays yes or no, and cites the policy.CompetentThis answerSuggests an alternative when asked.ExpertOffers a short, specific condition up front and says why it matters.This answer shows the habit, but it reached the key idea after a further question, so it reads as Competent at most.What an expert addsA flat no sends the salesperson back with nothing. A conditional yes hands them something to take to the customer. Experienced counsel keeps the conversation going by naming the price of agreement.From the habit card Offer a yes-if. Draft, not yet reviewed by an expert.The reasoning behind this questionHideWhat this point practicesOffers a conditional yes that names what would make the request acceptable.The scenario's answerOffer a yes-if: we could agree to a separate, higher cap for data breaches, set at a stated sum. Because Northwind's account holds only usage logs, a figure like that is a small exposure, and Dana has something specific to take to their lawyer today.Key ideasA conditional yes keeps the deal moving and keeps the risk in view.A condition is only useful if the business can act on it.The aim is a path forward, not a trade for its own sake.PitfallsYour reply is a flat no with a clause number attached.Add one sentence that begins 'We could agree if'.This is the AI mentor's reading of your answer.",
      ]
    `);
  });
});

describe('Reflect', () => {
  const reflectState = (): SessionState => ({
    ...ownAt('reflect'),
    asked: [
      { question: 'Who signed the order form?', fact: null, reply: 'The sales lead did.' },
      { question: 'When does the quarter close?', fact: null, reply: '', findOut: true },
    ],
  });
  async function atReflect(entries: ScriptEntry[] = []) {
    await store.saveScenario(ownScenario());
    return mount(reflectState(), [{ purpose: 'reflect_narrative', reply: NARRATIVE }, ...entries]);
  }

  test("Reflect shows the learner's questions, the counsel's questions with why, and the find-out list, and no verdict on whether a question mattered", async () => {
    await atReflect();
    const raised = screen.getByRole('list', { name: RAISED_HEADING });
    expect(within(raised).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Who signed the order form?What you know: The sales lead did.',
      'When does the quarter close?To find out',
    ]);
    const counsel = screen.getByRole('list', { name: COUNSEL_HEADING });
    // Each question already opens with its question word: the word shows once (C3), not "What What does…".
    expect(READ.counsel.every((c) => c.question.toLowerCase().startsWith(`${c.word} `))).toBe(true);
    expect(within(counsel).getAllByRole('listitem').map((li) => li.textContent)).toEqual(READ.counsel.map((c) => `${c.question}${c.why}`));
    expect(within(counsel).getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)).toEqual(READ.counsel.map((c) => c.question.split(' ')[0]));
    // Under the line saying a model wrote them.
    const heading = screen.getByRole('heading', { name: COUNSEL_HEADING });
    expect(heading.nextElementSibling!.textContent).toBe(OWN_LINE);
    expect(within(screen.getByRole('list', { name: FIND_OUT_HEADING })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['When does the quarter close?']);
    const page = document.body.textContent!;
    for (const verdict of ['Did it matter', 'Most of all.', 'Not here.', 'Missed', "expert's answer", 'mattered']) expect(page).not.toContain(verdict);
    expect(screen.queryByRole('table', { name: 'What you asked, and what mattered here' })).toBeNull();
  });

  test.each([
    ['what', "What's the fee for leaving early?", 'What'],
    ['what', 'What’s the fee for leaving early?', 'What'],
    ['how', 'How, in practice, would the exit be handled?', 'How'],
    ['why', 'Why?', 'Why'],
    ['who', 'WHO, besides the sales lead, signed it?', 'WHO'],
    ['when', 'When... does the quarter close?', 'When'],
  ])('a counsel question opening with its word %s, with punctuation or "\'s" on it, shows the word once: %s', async (word, question, bold) => {
    const s = ownScenario('guided', { own: { ...ownScenario().own!, counsel: [{ word: word as 'what', question, why: 'It sets the cost.' }] } });
    await store.saveScenario(s);
    await mount(ownAt('reflect', s), [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    const item = within(screen.getByRole('list', { name: COUNSEL_HEADING })).getByRole('listitem');
    expect(item.textContent).toBe(`${question}It sets the cost.`);
    expect(item.querySelector('strong')?.textContent).toBe(bold);
  });

  test('a first word that only begins with the question word is not taken for it: the word is shown before it', async () => {
    const s = ownScenario('guided', { own: { ...ownScenario().own!, counsel: [{ word: 'what', question: 'Whatever the fee, does the customer still leave?', why: 'It sets the cost.' }] } });
    await store.saveScenario(s);
    await mount(ownAt('reflect', s), [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    const item = within(screen.getByRole('list', { name: COUNSEL_HEADING })).getByRole('listitem');
    expect(item.textContent).toBe('What Whatever the fee, does the customer still leave?It sets the cost.');
  });

  test("a counsel question that does not open with its word keeps the word before it", async () => {
    const s = ownScenario('guided', { own: { ...ownScenario().own!, counsel: [{ word: 'how', question: 'In what way does the fee apply?', why: 'It sets the cost.' }] } });
    await store.saveScenario(s);
    await mount(ownAt('reflect', s), [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    const counsel = screen.getByRole('list', { name: COUNSEL_HEADING });
    expect(within(counsel).getByRole('listitem').textContent).toBe('How In what way does the fee apply?It sets the cost.');
  });

  test('the hypothetical is labelled as proposed by the AI mentor, and its note is asked for no conclusion about the matter', async () => {
    const { user, provider } = await atReflect([{ purpose: 'variant', reply: { note: VARIANT_NOTE } }]);
    expect(screen.getByRole('heading', { name: HYPOTHETICAL_HEADING })).toBeInTheDocument();
    expect(HYPOTHETICAL_HEADING).toBe('A hypothetical, proposed by the AI mentor');
    expect(screen.getByText(READ.hypothetical)).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
    await user.click(button('Send'));
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    const call = provider.calls.find((c) => c.purpose === 'variant')!;
    expect(call.system).toMatch(/Give no conclusion about the matter/);
    expect(call.system).toContain(OWN_RULES);
    // One exchange: no second box, no second question.
    expect(screen.queryByRole('textbox', { name: HYPOTHETICAL_LABEL })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  });

  test("a note refused on the device after every ask keeps the reply and says so, with one Try again and then none (T26-g)", async () => {
    const bad = { purpose: 'variant' as const, reply: { note: 'Priya Raman would see this differently.' } };
    const { user, provider } = await atReflect(Array.from({ length: 2 * (MAX_REASKS + 1) }, () => bad));
    await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
    await user.click(button('Send'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(NO_NOTE_LINE);
    expect(NO_NOTE_LINE).toBe('The mentor could not write a note on that just now.');
    expect(screen.queryByText(/Priya/)).toBeNull();
    expect(screen.getByText(REPLY)).toBeInTheDocument();
    expect(await saved()).toMatchObject({ variantReply: REPLY, variantNote: null });
    expect(provider.calls.filter((c) => c.purpose === 'variant')).toHaveLength(MAX_REASKS + 1);
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(provider.calls.filter((c) => c.purpose === 'variant')).toHaveLength(2 * (MAX_REASKS + 1)));
    expect(provider.calls.at(-1)!.user).toContain(REPLY);
    // Refused again: the line stays, and there is no second Try again.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent(NO_NOTE_LINE);
    expect(screen.getByText(REPLY)).toBeInTheDocument();
  });

  describe('the session can be finished whatever the note\'s fate', () => {
    const bad = { purpose: 'variant' as const, reply: { note: 'Priya Raman would see this differently.' } };
    const asks = (n: number) => Array.from({ length: n }, () => bad);
    /** Presses `control` and checks the session finished: saved as done, and the screen handed back. */
    async function finishesWith(user: ReturnType<typeof userEvent.setup>, onExit: () => void, control: HTMLElement) {
      expect(control).toBeEnabled();
      await user.click(control);
      await waitFor(() => expect(onExit).toHaveBeenCalled());
      expect((await saved()).stage).toBe('done');
    }
    const reply = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
      await user.click(button('Send'));
    };

    test('never answered: Done for now finishes it', async () => {
      const { user, onExit } = await atReflect();
      await finishesWith(user, onExit, button('Done for now'));
    });

    test('the note written: Done for now finishes it', async () => {
      const { user, onExit } = await atReflect([{ purpose: 'variant', reply: { note: VARIANT_NOTE } }]);
      await reply(user);
      expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
      await finishesWith(user, onExit, button('Done for now'));
    });

    /**
     * Sends the reply to a note that never comes, checks the note is being written (asked for, with no note, no line and
     * no Move on), presses Done for now, and lets the wait for the call run out. Returns what was saved.
     */
    async function doneWhileWriting(): Promise<SessionState> {
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const { provider, onExit } = await atReflect([{ purpose: 'variant', reply: { hang: true } }]);
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        await reply(user);
        await waitFor(() => expect(provider.calls.map((c) => c.purpose)).toContain('variant'));
        expect(screen.queryByText(VARIANT_NOTE)).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Move on' })).toBeNull();
        const done = button('Done for now');
        expect(done).toBeEnabled();
        await user.click(done);
        await vi.advanceTimersByTimeAsync(FINISH_WAIT_MS + 100);
        await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
        return await saved();
      } finally {
        vi.useRealTimers();
      }
    }

    test('while the note is being written: Done for now is on the screen and finishes it (R5)', async () => {
      const st = await doneWhileWriting();
      expect(st.stage).toBe('done');
      expect(st.variantNote).toBeNull();
    });

    test('a reply whose note was still being written when Done for now was pressed is stored (R8)', async () => {
      expect(await doneWhileWriting()).toMatchObject({ stage: 'done', variantReply: REPLY, variantNote: null });
    });

    test.each([
      ['refused on the device', asks(MAX_REASKS + 1)],
      ['failed', [{ purpose: 'variant' as const, reply: { fail: 'network' as const } }]],
    ])('the note %s: Move on beside the line finishes it, as Move on does in a written session', async (_n, entries) => {
      const { user, onExit } = await atReflect(entries);
      await reply(user);
      const alert = await screen.findByRole('alert');
      expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      await finishesWith(user, onExit, within(alert).getByRole('button', { name: 'Move on' }));
    });

    test('the one Try again spent: Move on is still there and finishes it', async () => {
      const { user, onExit } = await atReflect(asks(2 * (MAX_REASKS + 1)));
      await reply(user);
      await user.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull());
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(NO_NOTE_LINE);
      await finishesWith(user, onExit, within(alert).getByRole('button', { name: 'Move on' }));
    });
  });

  test('a provider failure with its own sentence keeps Try again as long as that sentence shows, as a written scenario\'s Reflect does', async () => {
    // A refused note first, so its one Try again is spent: the failures after it still keep theirs.
    const bad = { purpose: 'variant' as const, reply: { note: 'Priya Raman would see this differently.' } };
    const { user, provider } = await atReflect([
      ...Array.from({ length: MAX_REASKS + 1 }, () => bad),
      { purpose: 'variant', reply: { fail: 'network' } },
      { purpose: 'variant', reply: { fail: 'rate_limit' } },
      { purpose: 'variant', reply: { note: VARIANT_NOTE } },
    ]);
    await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
    await user.click(button('Send'));
    expect(await screen.findByRole('alert')).toHaveTextContent(NO_NOTE_LINE);
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(failMessage('scripted', 'network', 'reflect')));
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(failMessage('scripted', 'rate_limit', 'reflect')));
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(VARIANT_NOTE)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(provider.calls.filter((c) => c.purpose === 'variant')).toHaveLength(MAX_REASKS + 4);
  });
});

describe('Advise', () => {
  test('a session stored before the choice resumes with the guess selected, and a choice made is kept', async () => {
    await store.saveScenario(ownScenario());
    const first = await mount(ownAt('advise'), []);
    expect(screen.getByRole('radio', { name: 'A business colleague' })).toBeChecked();
    await first.user.click(screen.getByRole('radio', { name: 'A supervising lawyer' }));
    await waitFor(async () => expect((await saved()).audience).toBe('supervising lawyer'));
    first.view.unmount();
    await mount(await saved(), []);
    expect(screen.getByRole('radio', { name: 'A supervising lawyer' })).toBeChecked();
    expect(screen.getByText('Who are you writing to?')).toBeInTheDocument();
  });

  test("a note refused after every ask leaves the draft, says the mentor could not assess it, and lets the learner move on", async () => {
    await store.saveScenario(ownScenario());
    const bad = { purpose: 'draft_note' as const, reply: { note: 'Priya Raman would want the fee named.' } };
    const { user } = await mount(ownAt('advise'), Array.from({ length: MAX_REASKS + 1 }, () => bad));
    await user.type(screen.getByRole('textbox', { name: OWN_DRAFT_LABEL }), DRAFT);
    await user.click(button('Send'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The mentor could not assess that answer. Try again, or move on.');
    expect(screen.queryByText(/Priya/)).toBeNull();
    expect((await saved()).draft).toBe(DRAFT);
    expect(button('Continue')).toBeEnabled();
  });

  test('a scenario stored with placeholders still opens and its notes are checked as before', async () => {
    // Stored before the text was sent as written: its text holds the placeholders the paste step used to write.
    const legacy = ownScenario('guided', { own: { ...ownScenario().own!, text: PLACEHOLDER_TEXT } });
    expect(ScenarioSchema.safeParse(legacy).success).toBe(true);
    const KEPT = 'The draft leads with the ask; it could say what Name A at Company A needs before [amount] is returned.';
    await store.saveScenario(legacy);
    const { user, provider } = await mount(ownAt('advise', legacy), [
      { purpose: 'draft_note', reply: { note: 'The draft could say what Name B needs first.' } },
      { purpose: 'draft_note', reply: { note: 'The draft could say what Company B needs first.' } },
      { purpose: 'draft_note', reply: { note: KEPT } },
    ]);
    // It opens: its title and the Advise stage.
    expect(screen.getByText(`Scenario: ${legacy.title}`)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: OWN_ADVISE_HEADING })).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: OWN_DRAFT_LABEL }), DRAFT);
    await user.click(button('Send'));
    // A placeholder the text does not hold is refused with the placeholder line; those it holds are accepted.
    expect(await screen.findByText(KEPT)).toBeInTheDocument();
    expect(provider.calls.map((c) => c.purpose)).toEqual(['draft_note', 'draft_note', 'draft_note']);
    for (const again of provider.calls.slice(1)) expect(again.user.split(FEEDBACK_HEAD)[1]).toContain(BRINGS_IN_PLACEHOLDER);
    expect(screen.queryByText(/Name B|Company B/)).toBeNull();
  });
});

describe('a deleted scenario stays deleted (ruling T26-k)', () => {
  const GONE = 'This scenario was deleted. Nothing more is saved.';

  test('deleted through another store handle while its session is open: the next save writes nothing, the line shows with focus, and no call is made', async () => {
    await store.saveScenario(ownScenario());
    const { user, provider, onExit } = await mount(ownAt('analyse'), [readOf(false)]);
    const other = await openStore();
    await other.deleteScenario(ownScenario().id);
    expect(await store.getSession('sess')).toBeUndefined();
    await user.click(button("I'm not sure"));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(GONE);
    expect(alert).toHaveFocus();
    await new Promise((r) => setTimeout(r, 30));
    expect(await store.getSession('sess')).toBeUndefined();
    expect(provider.calls).toEqual([]);
    expect(screen.queryByRole('textbox', { name: 'Your answer' })).toBeNull();
    await user.click(within(alert).getByRole('button', { name: 'Back to Home' }));
    expect(onExit).toHaveBeenCalled();
  });

  test('finishing a session of a deleted scenario writes no evidence and no session', async () => {
    await store.saveScenario(ownScenario());
    const { user } = await mount(ownAt('reflect'), [{ purpose: 'reflect_narrative', reply: NARRATIVE }]);
    await (await openStore()).deleteScenario(ownScenario().id);
    await user.click(screen.getAllByRole('button', { name: 'Done for now' }).at(-1)!);
    expect(await screen.findByRole('alert')).toHaveTextContent(GONE);
    expect(await store.getHabits()).toEqual([]);
    expect(await store.getSession('sess')).toBeUndefined();
  });
});

describe('when the on-device check could not be loaded (M2)', () => {
  /** An own session at `stage` on a screen whose vocabulary loader fails `failures` times, then works. */
  async function withoutCheck(stage: 'advise' | 'reflect', failures: number, entries: ScriptEntry[]) {
    await store.saveScenario(ownScenario());
    await store.saveSession(ownAt(stage));
    let calls = 0;
    const loadVocabulary = vi.fn(async () => {
      calls++;
      if (calls <= failures) throw new Error('chunk failed');
      return V;
    });
    const provider = new ScriptedProvider(entries);
    render(<SessionView store={store} catalog={catalogOf(ownContent)} provider={provider} sessionId="sess" onExit={() => {}} loadVocabulary={loadVocabulary} />);
    await screen.findByRole('button', { name: 'Done for now' });
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-stage-heading'));
    if (stage === 'reflect') await narrativeSettled();
    return { provider, loadVocabulary, user: userEvent.setup() };
  }

  test('Advise makes no call and says the mentor could not assess; Try again loads the check again before it says so a second time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { provider, loadVocabulary, user } = await withoutCheck('advise', 3, [{ purpose: 'draft_note', reply: { note: NOTE } }]);
    expect(loadVocabulary).toHaveBeenCalledTimes(1);
    await user.type(screen.getByRole('textbox', { name: OWN_DRAFT_LABEL }), DRAFT);
    await user.click(button('Send'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The mentor could not assess that answer. Try again, or move on.');
    expect(loadVocabulary).toHaveBeenCalledTimes(2);
    expect(provider.calls).toEqual([]);
    await user.click(button('Try again'));
    await waitFor(() => expect(loadVocabulary).toHaveBeenCalledTimes(3));
    expect(await screen.findByRole('alert')).toHaveTextContent('The mentor could not assess that answer.');
    expect(provider.calls).toEqual([]);
    // The check loads at last: the note is asked for and shown.
    await user.click(button('Try again'));
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    expect(loadVocabulary).toHaveBeenCalledTimes(4);
    expect(provider.calls.map((c) => c.purpose)).toEqual(['draft_note']);
    warn.mockRestore();
  });

  test('Reflect makes no call for the note, keeps the reply, and says the note could not be written', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { provider, user } = await withoutCheck('reflect', 99, [{ purpose: 'reflect_narrative', reply: NARRATIVE }, { purpose: 'variant', reply: { note: VARIANT_NOTE } }]);
    await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
    await user.click(button('Send'));
    expect(await screen.findByRole('alert')).toHaveTextContent(NO_NOTE_LINE);
    expect(provider.calls.filter((c) => c.purpose === 'variant')).toEqual([]);
    expect(await saved()).toMatchObject({ variantReply: REPLY, variantNote: null });
    warn.mockRestore();
  });
});

describe("Reflect's own failure sentences (M3)", () => {
  test.each(['refused', 'network', 'auth'] as const)("a %s failure shows its own sentence, not the note line, and the reply is kept", async (reason) => {
    await store.saveScenario(ownScenario());
    const { user } = await mount(ownAt('reflect'), [{ purpose: 'reflect_narrative', reply: NARRATIVE }, { purpose: 'variant', reply: { fail: reason } }]);
    await user.type(screen.getByRole('textbox', { name: HYPOTHETICAL_LABEL }), REPLY);
    await user.click(button('Send'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(failMessage('scripted', reason, 'reflect'));
    expect(alert).not.toHaveTextContent('cancel and change your text');
    expect(alert).not.toHaveTextContent(NO_NOTE_LINE);
    expect(screen.getByText(REPLY)).toBeInTheDocument();
  });
});
