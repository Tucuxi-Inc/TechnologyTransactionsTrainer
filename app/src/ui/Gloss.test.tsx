import 'fake-indexeddb/auto';
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { nextPoint, pressHelp } from '@/engine/analyse';
import type { GlossTerm } from '@/engine/levels';
import { startSession, type SessionState } from '@/engine/session';
import type { TopicCard } from '@/content/schema';
import type { Store } from '@/store/db';
import type { MockInstance } from 'vitest';
import { at, content, freshStore, mount, s, store, whole } from '@/ui/session/session-test-kit';
import { CoachMark } from './CoachMark';
import { GLOSS_EDGE, Glossed, PlainWords } from './Gloss';

const TERMS: GlossTerm[] = [
  { term: 'liability cap', meaning: 'The most one side can be made to pay.' },
  { term: 'cap', meaning: 'A limit.' },
  { term: 'escrow', meaning: 'Held by a third party until a condition is met.' },
];
const glossButtons = (el: HTMLElement = document.body) => within(el).queryAllByRole('button');

/** Lines of one screen, rendered in order with one `seen` set, as a stage does. */
function Screen({ lines, on = true, terms = TERMS }: { lines: string[]; on?: boolean; terms?: GlossTerm[] }) {
  const seen = new Set<string>();
  return (
    <div>
      {lines.map((l, i) => (
        <p key={i} data-testid={`line${i}`}>
          <Glossed text={l} terms={terms} on={on} seen={seen} />
        </p>
      ))}
    </div>
  );
}

describe('Glossed', () => {
  test('a term is glossed the first time it appears on a screen and not the second', () => {
    render(<Screen lines={['Put the funds in escrow until Friday.', 'The escrow agent and the Escrow terms.']} />);
    expect(glossButtons(screen.getByTestId('line0')).map((b) => b.textContent)).toEqual(['escrow']);
    // Seen already on this screen: not marked again, in any case.
    expect(glossButtons(screen.getByTestId('line1'))).toEqual([]);
    // Every word is still shown, in order.
    expect(screen.getByText(whole('The escrow agent and the Escrow terms.'))).toBeInTheDocument();
  });

  test('a term twice in one line is marked once; whole words only, any case', () => {
    render(<Screen lines={['ESCROW now, escrow later; escrowed funds and capital are not terms.']} />);
    expect(glossButtons().map((b) => b.textContent)).toEqual(['ESCROW']);
  });

  test('a new screen (a new set) marks the term again', () => {
    const { unmount } = render(<Screen lines={['Use escrow.']} />);
    expect(glossButtons()).toHaveLength(1);
    unmount();
    render(<Screen lines={['Use escrow.']} />);
    expect(glossButtons()).toHaveLength(1);
  });

  test('a term inside a longer term is not marked twice', () => {
    render(<Screen lines={['They want the liability cap removed.', 'Keep the liability cap; a cap is still a cap.']} />);
    // The longer term is matched whole; "cap" inside it is not marked on its own.
    expect(glossButtons(screen.getByTestId('line0')).map((b) => b.textContent)).toEqual(['liability cap']);
    // "liability cap" is seen; the first lone "cap" is a term of its own, marked once.
    expect(glossButtons(screen.getByTestId('line1')).map((b) => b.textContent)).toEqual(['cap']);
    // Its meaning is the lone term's, not the longer one's.
    expect(screen.getByRole('button', { name: 'cap' })).toHaveAccessibleDescription('A limit.');
  });

  test('a term at the start of a longer one is not marked on its own there, whatever order the terms come in', () => {
    const terms: GlossTerm[] = [
      { term: 'escrow', meaning: 'Held by a third party.' },
      { term: 'escrow agent', meaning: 'Who holds it.' },
    ];
    render(<Screen lines={['The escrow agent holds it.', 'Then the escrow is released.']} terms={terms} />);
    expect(glossButtons(screen.getByTestId('line0')).map((b) => b.textContent)).toEqual(['escrow agent']);
    expect(glossButtons(screen.getByTestId('line1')).map((b) => b.textContent)).toEqual(['escrow']);
  });

  test('a lone term seen first leaves a later longer term still to be marked', () => {
    render(<Screen lines={['A cap first.', 'Then the liability cap.']} />);
    expect(glossButtons().map((b) => b.textContent)).toEqual(['cap', 'liability cap']);
  });

  test('with the glossary off no term is marked', () => {
    render(<Screen lines={['Put the liability cap and the escrow in.', 'A cap.']} on={false} />);
    expect(glossButtons()).toEqual([]);
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
    expect(screen.getByText('Put the liability cap and the escrow in.')).toBeInTheDocument();
  });

  test("rendered twice by React's development check, a line keeps its own marks", () => {
    render(
      <StrictMode>
        <Screen lines={['Use escrow.', 'Escrow again.']} />
      </StrictMode>,
    );
    expect(glossButtons(screen.getByTestId('line0')).map((b) => b.textContent)).toEqual(['escrow']);
    expect(glossButtons(screen.getByTestId('line1'))).toEqual([]);
  });

  test('the meaning is reachable by keyboard and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<Screen lines={['Put the funds in escrow.']} />);
    const term = screen.getByRole('button', { name: 'escrow' });
    // Tied by aria-describedby whether shown or not.
    expect(term).toHaveAccessibleDescription('Held by a third party until a condition is met.');
    const tip = document.getElementById(term.getAttribute('aria-describedby')!)!;
    expect(tip).toHaveAttribute('role', 'tooltip');
    expect(tip).not.toBeVisible();
    await user.tab();
    expect(term).toHaveFocus();
    expect(tip).toBeVisible();
    await user.keyboard('{Escape}');
    expect(tip).not.toBeVisible();
    expect(term).toHaveFocus();
    // Tab away and back: it shows again.
    await user.tab({ shift: true });
    await user.tab();
    expect(tip).toBeVisible();
  });

  test('a meaning opened by hover stays open while the pointer moves onto it, and Escape closes it wherever focus is', async () => {
    const user = userEvent.setup();
    render(<Screen lines={['Put the funds in escrow.']} />);
    const term = screen.getByRole('button', { name: 'escrow' });
    const tip = document.getElementById(term.getAttribute('aria-describedby')!)!;
    await user.hover(term);
    expect(tip).toBeVisible();
    // From the term onto the meaning: still open.
    await user.hover(tip);
    expect(tip).toBeVisible();
    // Focus is not on the term.
    expect(term).not.toHaveFocus();
    expect(document.activeElement).toBe(document.body);
    await user.keyboard('{Escape}');
    expect(tip).not.toBeVisible();
    // The pointer leaving and coming back shows it again.
    await user.unhover(tip);
    await user.hover(term);
    expect(tip).toBeVisible();
    await user.unhover(term);
    expect(tip).not.toBeVisible();
  });

  test('a tapped meaning closes on Escape and when focus leaves', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Screen lines={['Put the funds in escrow.']} />
        <button type="button">elsewhere</button>
      </>,
    );
    const term = screen.getByRole('button', { name: 'escrow' });
    const tip = document.getElementById(term.getAttribute('aria-describedby')!)!;
    await user.click(term);
    await user.unhover(term);
    expect(tip).toBeVisible();
    await user.keyboard('{Escape}');
    expect(tip).not.toBeVisible();
    await user.click(term);
    await user.unhover(term);
    expect(tip).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    expect(tip).not.toBeVisible();
  });

  test('a tapped meaning closes on a press outside it even when the term never took focus (as on iOS), and not on one inside', () => {
    render(
      <>
        <Screen lines={['Put the funds in escrow.']} />
        <p>Elsewhere on the page.</p>
      </>,
    );
    const term = screen.getByRole('button', { name: 'escrow' });
    const tip = document.getElementById(term.getAttribute('aria-describedby')!)!;
    // A tap that gives the button no focus: only the click arrives.
    fireEvent.click(term);
    expect(term).not.toHaveFocus();
    expect(tip).toBeVisible();
    // A press inside the meaning, or on the term, leaves it open.
    fireEvent.pointerDown(tip);
    fireEvent.touchStart(tip);
    fireEvent.pointerDown(term);
    expect(tip).toBeVisible();
    // A press anywhere else closes it.
    fireEvent.pointerDown(screen.getByText('Elsewhere on the page.'));
    expect(tip).not.toBeVisible();
    // And a touch elsewhere does too.
    fireEvent.click(term);
    expect(tip).toBeVisible();
    fireEvent.touchStart(document.body);
    expect(tip).not.toBeVisible();
  });

  describe('the meaning stays on the page', () => {
    const PAGE = 375;
    let at: { left: number; width: number };
    beforeEach(() => {
      Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: PAGE });
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const r = this.hasAttribute('data-gloss-box') ? { left: at.left, width: at.width } : { left: 0, width: 0 };
        return { ...r, right: r.left + r.width, top: 0, bottom: 0, height: 0, x: r.left, y: 0, toJSON: () => ({}) } as DOMRect;
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      delete (document.documentElement as unknown as Record<string, unknown>).clientWidth;
    });
    /** Where the meaning would start, on the page, once open: its unshifted place plus the shift it was given. */
    const openAt = async (left: number, width: number) => {
      at = { left, width };
      const user = userEvent.setup();
      const v = render(<Screen lines={['Put the funds in escrow.']} />);
      await user.click(screen.getByRole('button', { name: 'escrow' }));
      const box = document.querySelector<HTMLElement>('[data-gloss-box]')!;
      const start = left + (parseFloat(box.style.left) || 0);
      v.unmount();
      return start;
    };

    test('a meaning that would run past the right edge is moved left until it ends inside the gutter', async () => {
      const start = await openAt(300, 280);
      expect(start + 280).toBeLessThanOrEqual(PAGE - GLOSS_EDGE);
      expect(start).toBeGreaterThanOrEqual(GLOSS_EDGE);
    });
    test('one that fits stays under its term', async () => {
      expect(await openAt(40, 200)).toBe(40);
    });
    test('one that would start past the left gutter is moved right', async () => {
      expect(await openAt(4, 200)).toBe(GLOSS_EDGE);
    });
  });

  test('a term matched across a line break keeps its text, and its button collapses the break to a space', () => {
    render(
      <p className="whitespace-pre-line">
        <Glossed text={'Their liability\ncap is high.'} terms={TERMS} on seen={new Set()} />
      </p>,
    );
    const term = document.querySelector<HTMLElement>('[data-gloss]')!;
    expect(term.textContent).toBe('liability\ncap');
    // Tailwind's whitespace-normal: the button does not take the line's pre-line.
    expect(term).toHaveClass('whitespace-normal');
  });

  test('the meaning shows on hover and on a tap', async () => {
    const user = userEvent.setup();
    render(<Screen lines={['Put the funds in escrow.']} />);
    const term = screen.getByRole('button', { name: 'escrow' });
    const tip = document.getElementById(term.getAttribute('aria-describedby')!)!;
    await user.hover(term);
    expect(tip).toBeVisible();
    await user.unhover(term);
    expect(tip).not.toBeVisible();
    await user.click(term);
    expect(tip).toBeVisible();
  });
});

describe('Escape and a coach mark', () => {
  test('with a hint up and a meaning open, one Escape closes the meaning and leaves the hint; a second dismisses the hint as before', async () => {
    await freshStore();
    const user = userEvent.setup();
    render(
      <>
        <Screen lines={['Put the funds in escrow.']} />
        <CoachMark id="session-help" store={store}>
          <p>A hint.</p>
        </CoachMark>
      </>,
    );
    const hint = await screen.findByRole('note');
    const term = screen.getByRole('button', { name: 'escrow' });
    const tip = document.getElementById(term.getAttribute('aria-describedby')!)!;
    await user.hover(term);
    expect(tip).toBeVisible();
    await user.keyboard('{Escape}');
    expect(tip).not.toBeVisible();
    expect(hint).toBeInTheDocument();
    expect((await store.getSettings()).coachSeen).not.toContain('session-help');
    // No meaning open: Escape reaches the hint as it always did.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('note')).toBeNull());
    await waitFor(async () => expect((await store.getSettings()).coachSeen).toContain('session-help'));
  });
});

describe('PlainWords', () => {
  const topic = content.card(s.topics[0]) as TopicCard;
  const source = `From the topic card ${topic.name}.${topic.provenance.reviewed ? '' : ' Draft, not yet reviewed by an expert.'}`;

  test("a non-lawyer sees the deal in plain words, labelled as the topic card's; a law student does not", () => {
    const { unmount } = render(<PlainWords content={content} scenario={s} startingPoint="not_lawyer" />);
    const block = screen.getByRole('region', { name: 'In plain words' });
    expect(within(block).getByText(topic.what_it_is)).toBeInTheDocument();
    expect(within(block).getByText(topic.why_business_cares)).toBeInTheDocument();
    expect(within(block).getByText(source)).toBeInTheDocument();
    unmount();
    for (const sp of ['student', 'new_lawyer', 'practising', null] as const) {
      const v = render(<PlainWords content={content} scenario={s} startingPoint={sp} />);
      expect(screen.queryByText('In plain words')).toBeNull();
      v.unmount();
    }
  });

  test("a reviewed topic card's source line has no draft sentence", () => {
    const reviewed = { ...topic, provenance: { ...topic.provenance, reviewed: true } };
    render(<PlainWords content={{ card: () => reviewed }} scenario={s} startingPoint="not_lawyer" />);
    expect(screen.getByText(`From the topic card ${topic.name}.`)).toBeInTheDocument();
  });

  test('a scenario with no topic shows no plain-words block', () => {
    const none = content.scenario('uptime-promise');
    expect(none.topics).toEqual([]);
    render(<PlainWords content={content} scenario={none} startingPoint="not_lawyer" />);
    expect(screen.queryByText('In plain words')).toBeNull();
  });
});

describe('in a session', () => {
  let reads: MockInstance<Store['getSettings']>;
  let readsBefore = 0;
  beforeEach(async () => {
    await freshStore();
    reads = vi.spyOn(store, 'getSettings');
  });
  /** Mounts a session, noting how many settings reads there were before it. */
  const open = (st: SessionState) => {
    readsBefore = reads.mock.calls.length;
    return mount(st);
  };
  /** Where nothing on the screen can show it: the session's read of the settings has been made, has landed and has rendered. */
  const settled = async () => {
    await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(readsBefore));
    await act(async () => {
      await Promise.allSettled(reads.mock.results.map((r) => r.value));
    });
  };
  const colleague = () => screen.getByText(whole(s.ask.text)).closest('[data-speaker="colleague"]') as HTMLElement;

  /** The settings have been read: a non-lawyer's plain words are on the screen (so a missing mark is not a slow read). */
  const settingsRead = () => screen.findByRole('region', { name: 'In plain words' });

  test('the glossary follows the level until the learner chooses: guided on, independent off, a choice wins both ways', async () => {
    // Guided, no choice: the brief, read first, holds the first "cap"; the ask's is not marked again.
    let v = await mount(at('frame', 'guided', 'g'));
    const brief = await screen.findByText(whole(s.brief));
    await waitFor(() => expect(glossButtons(brief).map((b) => b.textContent)).toEqual(['cap']));
    expect(colleague().querySelectorAll('[data-gloss]')).toHaveLength(0);
    v.view.unmount();

    // Independent, no choice: off. The brief is not shown, and the ask is not marked.
    await store.saveSettings({ startingPoint: 'not_lawyer' });
    v = await mount(at('frame', 'independent', 'i'));
    await settingsRead();
    expect(document.querySelectorAll('[data-gloss]')).toHaveLength(0);
    v.view.unmount();

    // A choice of on wins at independent: the ask, now first, is marked.
    await store.saveSettings({ glossaryChoice: true });
    v = await mount(at('frame', 'independent', 'i2'));
    await waitFor(() => expect(colleague().querySelectorAll('[data-gloss]')).toHaveLength(1));
    v.view.unmount();

    // A choice of off wins at guided.
    await store.saveSettings({ glossaryChoice: false });
    v = await mount(at('frame', 'guided', 'g2'));
    await settingsRead();
    expect(screen.getByText(whole(s.brief))).toBeInTheDocument();
    expect(document.querySelectorAll('[data-gloss]')).toHaveLength(0);
    v.view.unmount();
  });

  test("the mentor's reveal in Analyze is glossed at guided, not at independent", async () => {
    const reveal = (level: 'guided' | 'independent', id: string): SessionState => {
      let st = at('analyse', level, id);
      for (let i = 0; i < 2; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
      return pressHelp(st, content, 'show', 6);
    };
    let v = await mount(reveal('guided', 'rg'));
    const line = () => [...document.querySelectorAll('[data-speaker="mentor"]')].find((e) => e.textContent?.startsWith(s.points[2].reveal.slice(0, 20)))!;
    await waitFor(() => expect(line().querySelectorAll('[data-gloss]')).toHaveLength(1));
    expect(within(line() as HTMLElement).getByRole('button', { name: 'cap' })).toHaveAccessibleDescription(
      (content.card(s.topics[0]) as TopicCard).glossary.find((g) => g.term === 'Cap')!.meaning,
    );
    v.view.unmount();
    // Read at independent once the settings are: a choice of on marks it there, so the setting is what turns it off.
    v = await open(reveal('independent', 'ri'));
    expect(line()).toBeDefined();
    await settled();
    expect(document.querySelectorAll('[data-gloss]')).toHaveLength(0);
    v.view.unmount();
    await store.saveSettings({ glossaryChoice: true });
    v = await mount(reveal('independent', 'ri2'));
    await waitFor(() => expect(line().querySelectorAll('[data-gloss]')).toHaveLength(1));
    v.view.unmount();
  });

  test("a non-lawyer sees the deal in plain words at the top of Frame, labelled as the topic card's; a law student does not", async () => {
    const topic = content.card(s.topics[0]) as TopicCard;
    await store.saveSettings({ startingPoint: 'not_lawyer' });
    let v = await mount(at('frame', 'guided', 'nl'));
    const block = await screen.findByRole('region', { name: 'In plain words' });
    expect(within(block).getByText(topic.what_it_is)).toBeInTheDocument();
    expect(within(block).getByText(topic.why_business_cares)).toBeInTheDocument();
    // The whole source line, exactly: this test card is unreviewed, so the draft sentence is part of it.
    expect(topic.provenance.reviewed).toBe(false);
    expect(within(block).getByText(/^From the topic card /).textContent).toBe(`From the topic card ${topic.name}. Draft, not yet reviewed by an expert.`);
    // At the top: before the brief and the ask.
    const brief = screen.getByText(whole(s.brief));
    expect(block.compareDocumentPosition(brief) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    v.view.unmount();

    // A law student, at guided: the glossary's mark in the brief says the settings have been read.
    await store.saveSettings({ startingPoint: 'student' });
    v = await mount(at('frame', 'guided', 'st'));
    await waitFor(() => expect(screen.getByText(whole(s.brief)).querySelectorAll('[data-gloss]')).toHaveLength(1));
    expect(screen.queryByText('In plain words')).toBeNull();
    v.view.unmount();
  });

  test('a scenario with no topic shows no plain-words block, even to a non-lawyer', async () => {
    await store.saveSettings({ startingPoint: 'not_lawyer' });
    const none = content.scenario('uptime-promise');
    await open(startSession(none, 'guided', 1, 'none'));
    await screen.findByText(whole(none.ask.text));
    await settled();
    expect(screen.queryByText('In plain words')).toBeNull();
  });
});
