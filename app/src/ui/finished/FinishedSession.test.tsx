import 'fake-indexeddb/auto';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';
import { CARDS_FAILED } from '@/ui/failures';
import { HIDE_THE_READ } from '@/ui/copy-batch-11';
import { REPLAY_LINK } from '@/ui/copy-batch-5';
import { STANDING_LINE, STANDING_LINE_DRAFT } from '@/ui/own/finished-copy';
import { CARDS_CHANGED, FINISHED_LINE, NO_ADVICE, NO_REPLY } from '@/ui/own/OwnFinished';
import { at, freshStore, mount, saved, routeTable, content as seedContent, s as seedScenario, READ_BACK } from '@/ui/session/session-test-kit';
import { content, DRAFT, DRAFT_NOTE, finishedOn, NARRATIVE, REPLY, VARIANT_NOTE, written } from './finished-test-kit';
import { FinishedSession } from './FinishedSession';

beforeEach(async () => {
  await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

const ROUTE = 'What you asked, and what mattered here';
const rowsOf = (table: HTMLElement) => within(table).getAllByRole('row').map((r) => r.textContent);

type Props = Parameters<typeof FinishedSession>[0];
function view(over: Partial<Props> = {}) {
  const w = written();
  const { session, records } = finishedOn(w, 'done-1', 1000);
  const onBack = vi.fn();
  render(
    <FinishedSession scenario={w} session={session} content={content()} cardsGone="changed" records={records} standing={STANDING_LINE_DRAFT} onBack={onBack} {...over} />,
  );
  return { onBack, session, user: userEvent.setup({ delay: null }) };
}

/** Every button on the page may only open a read, replay or go back: none sends, saves or asks anything. */
const READ_ONLY = /^((Show|Hide) the read for .+|Back|See what the mentor chose, on the map)$/;

test('the finished view holds no text box and no control that sends', async () => {
  for (const c of [content(), null]) {
    const { onBack, user } = view({ content: c, onReplay: vi.fn() });
    expect(screen.getByRole('heading', { level: 2, name: `Scenario: ${written().title}` })).toHaveFocus();
    expect(screen.getByText(FINISHED_LINE)).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toEqual([]);
    expect(document.querySelectorAll('input, textarea, select, [contenteditable="true"], form')).toHaveLength(0);
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
    for (const n of names) expect(n).toMatch(READ_ONLY);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    cleanup();
  }
});

/** Words as axe-core's label-in-name rule reads them: lower case, split at anything not a letter or number. */
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** The words an element shows: its text nodes, in document order, run together as the rule runs them. */
const shownWords = (el: Element) => {
  const parts: string[] = [];
  const walk = (n: Node) => (n.nodeType === Node.TEXT_NODE ? parts.push(n.nodeValue ?? '') : n.childNodes.forEach(walk));
  walk(el);
  return words(parts.join(''));
};
const inOrderWithin = (shown: string[], name: string[]) => name.some((_, i) => shown.every((w, j) => name[i + j] === w));

test("each read-back row's button shows its words in its name, in order (WCAG 2.5.3), and marks Show or Hide as it opens", async () => {
  const { user } = view();
  const buttons = screen.getAllByRole('button', { name: /^Show the read for / });
  expect(buttons.length).toBeGreaterThan(0);
  for (const b of buttons) {
    expect(shownWords(b).length).toBeGreaterThan(0);
    expect(inOrderWithin(shownWords(b), words(b.getAttribute('aria-label')!)), `shows "${shownWords(b).join(' ')}", named "${b.getAttribute('aria-label')}"`).toBe(true);
  }
  const word = (b: Element) => b.querySelector('[data-toggle-word]')!.getAttribute('data-toggle-word');
  expect(word(buttons[0])).toBe('Show');
  await user.click(buttons[0]);
  expect(buttons[0]).toHaveAttribute('aria-expanded', 'true');
  expect(word(buttons[0])).toBe('Hide');
});

test("a read-back button's name says Show while its read is closed and Hide (M137) while it is open, and back again", async () => {
  const { user } = view();
  const b = screen.getAllByRole('button', { name: /^Show the read for / })[0];
  const habit = b.getAttribute('aria-label')!.replace(/^Show the read for /, '');
  expect(habit.length).toBeGreaterThan(0);
  expect(b).toHaveAttribute('aria-expanded', 'false');
  await user.click(b);
  expect(b).toHaveAttribute('aria-expanded', 'true');
  expect(b).toHaveAccessibleName(HIDE_THE_READ(habit));
  // Open, its name and its drawn word agree: both say Hide, and its shown words are still in its name, in order.
  expect(inOrderWithin(shownWords(b), words(b.getAttribute('aria-label')!))).toBe(true);
  await user.click(b);
  expect(b).toHaveAttribute('aria-expanded', 'false');
  expect(b).toHaveAccessibleName(`Show the read for ${habit}`);
});

test('the finished view shows the opening, the read-back, the advice with its note and the changed fact with its note', () => {
  view();
  const w = written();
  expect(screen.getByText(w.ask.text)).toBeInTheDocument();
  expect(screen.getByText(w.brief)).toBeInTheDocument();
  // The question asked in Frame, and the colleague's reply as it was given.
  const log = screen.getByRole('log', { name: 'Your questions and the replies' });
  expect(within(log).getByText('Who else is affected if we agree?')).toBeInTheDocument();
  expect(within(log).getByText(w.facts[0].text)).toBeInTheDocument();
  expect(screen.getByRole('table', { name: READ_BACK })).toBeInTheDocument();
  expect(screen.getByText(NARRATIVE)).toBeInTheDocument();
  expect(screen.getByRole('table', { name: ROUTE })).toBeInTheDocument();
  expect(screen.getByText(DRAFT)).toBeInTheDocument();
  expect(screen.getByText(DRAFT_NOTE)).toBeInTheDocument();
  expect(screen.getByText(REPLY)).toBeInTheDocument();
  expect(screen.getByText(VARIANT_NOTE)).toBeInTheDocument();
  expect(screen.queryByText(CARDS_CHANGED)).toBeNull();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
});

test('with no advice or no reply stored, the view says so in its own lines', () => {
  const w = written();
  const { session, records } = finishedOn(w, 'done-2', 1000);
  render(
    <FinishedSession
      scenario={w}
      session={{ ...session, draft: null, notes: [], variantReply: null, variantNote: null }}
      content={content()}
      cardsGone="changed"
      records={records}
      standing={STANDING_LINE_DRAFT}
      onBack={() => {}}
    />,
  );
  expect(screen.getByText(NO_ADVICE)).toBeInTheDocument();
  expect(screen.getByText(NO_REPLY)).toBeInTheDocument();
});

test('M54 is drawn only when the replay is given, and opens it', async () => {
  view();
  expect(screen.queryByRole('button', { name: REPLAY_LINK })).toBeNull();
  cleanup();
  const onReplay = vi.fn();
  const { user } = view({ onReplay });
  await user.click(screen.getByRole('button', { name: REPLAY_LINK }));
  expect(onReplay).toHaveBeenCalledTimes(1);
});

test('cards that no longer fit: the stored parts show and CARDS_CHANGED stands where their reasoning would be', () => {
  view({ content: null, cardsGone: 'changed' });
  const w = written();
  expect(screen.getByText(CARDS_CHANGED)).toBeInTheDocument();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
  expect(screen.queryByRole('table', { name: READ_BACK })).toBeNull();
  // The stored turns of each point, in order: the reveal the learner was shown.
  expect(screen.getByText(w.points[0].reveal, { exact: false })).toBeInTheDocument();
  expect(screen.getByText(NARRATIVE)).toBeInTheDocument();
  expect(screen.getByText(DRAFT)).toBeInTheDocument();
  expect(screen.getByText(REPLY)).toBeInTheDocument();
  // The route table is read from the stored scenario alone, so it stays.
  expect(screen.getByRole('table', { name: ROUTE })).toBeInTheDocument();
});

test("cards that could not be loaded: the stored parts show and the cards' alert stands where their reasoning would be", () => {
  view({ content: null, cardsGone: 'unloaded' });
  expect(screen.getByRole('alert')).toHaveTextContent(CARDS_FAILED);
  expect(screen.queryByText(CARDS_CHANGED)).toBeNull();
  expect(screen.queryByRole('table', { name: READ_BACK })).toBeNull();
  expect(screen.getByText(written().points[0].reveal, { exact: false })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: ROUTE })).toBeInTheDocument();
});

test('the standing line is the one given, with the cards or without them', () => {
  for (const c of [content(), null]) {
    for (const line of [STANDING_LINE, STANDING_LINE_DRAFT]) {
      view({ content: c, standing: line });
      expect(screen.getByText(line)).toBeInTheDocument();
      expect(screen.queryByText(line === STANDING_LINE ? STANDING_LINE_DRAFT : STANDING_LINE)).toBeNull();
      cleanup();
    }
  }
});

test('the route table on the finished view is the one Reflect drew', async () => {
  await mount(at('reflect'));
  const drawn = rowsOf(routeTable());
  expect(drawn.length).toBeGreaterThan(1);
  const state = await saved();
  cleanup();
  const done: SessionState = { ...state, stage: 'done', updatedAt: 99 };
  render(
    <FinishedSession scenario={seedScenario} session={done} content={seedContent} cardsGone="changed" records={[]} standing={STANDING_LINE_DRAFT} onBack={() => {}} />,
  );
  expect(rowsOf(screen.getByRole('table', { name: ROUTE }))).toEqual(drawn);
});

test('no provider reaches the view: its props hold none, and its modules import none', () => {
  expectTypeOf<keyof Props>().toEqualTypeOf<'scenario' | 'session' | 'content' | 'cardsGone' | 'records' | 'standing' | 'onBack' | 'onReplay' | 'onOpenHabit'>();
  // No prop's type is one a provider could be passed as.
  expectTypeOf<Extract<Props[keyof Props], Provider>>().toBeNever();
  expectTypeOf<Provider>().not.toExtend<Props[keyof Props]>();
  // What it imports, followed all the way down, holds no code that sends or starts a session. The two modules OwnFinished's guard
  // does not follow (the coordinator's ruling, ui/own/OwnFinished.test.tsx) are not followed here either, and are pinned.
  const reached = valueGraph('ui/finished/FinishedSession.tsx', NOT_FOLLOWED);
  expect(reached.notFollowed.sort()).toEqual([...NOT_FOLLOWED].sort());
  expect(reached.chains.filter((c) => FORBIDDEN.test(c[c.length - 1])).map((c) => c.join(' -> '))).toEqual([]);
  expect(reached.dynamic, "a dynamic import() in the view's graph").toEqual([]);
  expect(reached.unresolved, 'an import the walk could not follow').toEqual([]);
  // It does reach the route table's leaf and the cards' alert, which it draws.
  const files = reached.chains.map((c) => c[c.length - 1]);
  expect(files).toContain('engine/route-table.ts');
  expect(files).toContain('ui/cards-failed.ts');
  // The one provider module it may reach reaches nothing else of the app's.
  expect(valueGraph('provider/reply-text.ts').chains.map((c) => c[c.length - 1])).toEqual(['provider/reply-text.ts']);
});

const SRC_DIR = resolve(__dirname, '..', '..');
/** Where a provider lives, the live session and its start (createSession is in useSession), the engine's own sends and its reading of the text. */
// One provider module is allowed, and pinned: provider/reply-text.ts, the text rules a reply is tidied by (reached through
// copy-batch-5's re-export of the picker's reasons, picker -> look-alike -> generate-shape). It sends nothing and imports no other
// provider code at run time; the test below holds it to that.
const FORBIDDEN = /^(provider\/(?!reply-text\.ts$)|ui\/session\/useSession|ui\/session\/SessionView|ui\/session\/ReflectStage|ui\/failures|engine\/reflect\.ts|engine\/session\.ts|engine\/own\/read|engine\/advise\.ts|engine\/generate\.ts)/;
// The same two exceptions as OwnFinished's guard: the run-time tests (App.finished.test.tsx: no provider call, no write, no fetch) cover them.
const NOT_FOLLOWED = ['ui/session/ReadBack.tsx', 'ui/session/parts.tsx'];

/**
 * The modules a file reaches by VALUE imports (relative and `@/`), each with the chain that reaches it. `import type` and
 * `export type` lines, and an import whose every name is `type`, do not count; a dynamic `import(` is listed. As OwnFinished's.
 */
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
