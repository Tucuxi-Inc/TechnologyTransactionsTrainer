import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { WHOLE_SET_MARKER } from '@/content/whole-set';
import { TEST_CONTENT_MARKER } from '@/test-content/raw';
import { tempPrefix } from '@/test-temp';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OWN_TEXT_MAX } from '@/content/schema';
import { OWN_TEXT_MIN } from '@/engine/own/identify';
import { OWN_READ_MIN_WORDS, readOwn, wordCount } from '@/engine/own/read';
import { catalogOf } from '@/content/catalog';
import { testContent } from '@/test-content';
import {
  ANTHROPIC_NOTICE,
  OLLAMA_CHOICE_NOTICE,
  OLLAMA_CLOUD_NOTICE,
  OLLAMA_LOCAL_NOTICE,
} from '@/legal/provider-notice';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { capText, OwnPaste, type OwnDraft, type OwnSend } from './OwnPaste';
import { OwnRead } from './OwnRead';
import * as NoticeModule from './SendNotice';
import { OWN_SEND_BACK, OWN_SEND_CONFIRM, OWN_SEND_HEADING } from './SendNotice';
import type { Confirmed } from '@/engine/own/confirmed';
import { asConfirmed } from '@/engine/own/own-test-kit';

// The word list the reading's check uses is never loaded by this screen: importing it here records the import and never
// settles, so a screen that loaded it, or waited for it, would be caught.
const vocabulary = vi.hoisted(() => ({ imports: 0 }));
vi.mock('virtual:ttt-vocabulary', async () => {
  vocabulary.imports++;
  return new Promise(() => {});
});

const throwing = (id: Provider['id'], model: string): Provider => {
  const boom = () => {
    throw new Error('the provider must not be called from this screen');
  };
  return { id, model, listModels: boom, structured: boom, text: boom } as unknown as Provider;
};
const ANTH = throwing('anthropic', 'claude-opus-x');
/** A provider whose every method is a spy, so a call that is caught and swallowed is still seen. */
const spied = (id: Provider['id'], model: string) => {
  const listModels = vi.fn(async () => ({ ok: false as const, reason: 'provider' as const, message: 'x' }));
  const structured = vi.fn(async () => ({ ok: false as const, reason: 'provider' as const, message: 'x' }));
  const text = vi.fn(async () => ({ ok: false as const, reason: 'provider' as const, message: 'x' }));
  return { provider: { id, model, listModels, structured, text } as unknown as Provider, listModels, structured, text };
};
/** Enough words for the reading step's floor, with no capital, number or name of its own. */
const TAIL = ' the reseller says the product did not do what was promised, and our sales team does not agree with that at all.';
/** A text with a company, an amount, a person and an email address in it: sent as written. */
const TEXT =
  'Our reseller, Brightwell Systems Inc, wants $2.4 million back. Their counsel Priya Raman wrote from priya@brightwell.example on Tuesday, and' + TAIL;

function setup(over: Partial<Parameters<typeof OwnPaste>[0]> = {}) {
  const onSend = vi.fn<(sent: OwnSend) => void>();
  const onCancel = vi.fn<() => void>();
  render(<OwnPaste provider={ANTH} remote={null} onSend={onSend} onCancel={onCancel} {...over} />);
  return { onSend, onCancel };
}
// userEvent.type treats { and [ as special; paste is faster for long text
async function enter(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(screen.getByRole('textbox'));
  await user.paste(text);
}
const SEND = 'Send to the mentor';
const sendButton = () => screen.getByRole('button', { name: SEND });
const notice = () => screen.queryByRole('dialog', { name: OWN_SEND_HEADING });
const noticeButton = (name: string) => within(notice()!).getByRole('button', { name });

test('the heading and the intro are shown, and nothing about a check', () => {
  setup();
  expect(screen.getByRole('heading', { name: 'Bring your own' })).toBeInTheDocument();
  expect(
    screen.getByText('Describe a situation you are facing or have seen. The mentor will help you think it through. It will not tell you the answer.'),
  ).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/looks for names|This check is an aid|Getting the check ready|on-device check/);
});

test('the screen shows no findings, no tick boxes and no "What will be sent" region', async () => {
  const user = userEvent.setup();
  setup();
  await enter(user, TEXT);
  expect(screen.queryAllByRole('checkbox')).toEqual([]);
  expect(screen.queryByRole('region', { name: 'What will be sent' })).toBeNull();
  expect(screen.queryByText(/^Replace with /)).toBeNull();
  expect(document.querySelector('mark')).toBeNull();
});

test('pressing Send on the screen sends nothing and opens the notice', async () => {
  const user = userEvent.setup();
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  const { provider, listModels, structured, text } = spied('anthropic', 'claude-opus-x');
  try {
    const { onSend } = setup({ provider });
    await enter(user, TEXT);
    expect(notice()).toBeNull();
    await user.click(sendButton());
    expect(notice()).toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of [listModels, structured, text]) expect(spy).not.toHaveBeenCalled();
    await user.click(noticeButton(OWN_SEND_CONFIRM));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of [listModels, structured, text]) expect(spy).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('Cancel on the screen sends nothing and leaves', async () => {
  const user = userEvent.setup();
  const { onSend, onCancel } = setup();
  await enter(user, TEXT);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onSend).not.toHaveBeenCalled();
});

test('confirming sends the text exactly as typed, cut at the limit', async () => {
  const user = userEvent.setup();
  // Names, an amount, an email, an emoji and white space at both ends: all kept; then a paste over the cap is cut there.
  const typed = `  \n  The 😀 customer ${TEXT}\n  \n`;
  const one = setup();
  await enter(user, typed);
  await user.click(sendButton());
  await user.click(noticeButton(OWN_SEND_CONFIRM));
  expect(one.onSend).toHaveBeenCalledTimes(1);
  expect(one.onSend.mock.calls[0][0]).toEqual({ text: typed });
  expect(Object.keys(one.onSend.mock.calls[0][0])).toEqual(['text']);
  cleanup();

  const long = `${TEXT} `.repeat(Math.ceil(OWN_TEXT_MAX / TEXT.length) + 1);
  const two = setup();
  await enter(user, long);
  await user.click(sendButton());
  await user.click(noticeButton(OWN_SEND_CONFIRM));
  expect(two.onSend.mock.calls[0][0].text).toBe(long.slice(0, OWN_TEXT_MAX));
  expect(two.onSend.mock.calls[0][0].text).toBe(capText(long));
});

test('going back returns focus to Send', async () => {
  const user = userEvent.setup();
  const { onSend } = setup();
  await enter(user, TEXT);
  await user.click(sendButton());
  await user.click(noticeButton(OWN_SEND_BACK));
  expect(notice()).toBeNull();
  expect(sendButton()).toHaveFocus();
  expect(screen.getByRole('textbox')).toHaveValue(TEXT);
  expect(onSend).not.toHaveBeenCalled();
});

test('the cursor’s place in the box is kept after Go back and after Escape', async () => {
  const user = userEvent.setup();
  setup();
  await enter(user, TEXT);
  const box = screen.getByRole('textbox') as HTMLTextAreaElement;
  for (const leave of ['Go back', 'Escape'] as const) {
    box.focus();
    box.setSelectionRange(14, 37);
    await user.click(sendButton());
    if (leave === 'Go back') await user.click(noticeButton(OWN_SEND_BACK));
    else await user.keyboard('{Escape}');
    expect(notice()).toBeNull();
    expect(screen.getByRole('textbox')).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([14, 37]);
    expect(box.value).toBe(TEXT);
  }
});

test('two quick presses open one notice and make one send', async () => {
  const user = userEvent.setup();
  const { onSend } = setup();
  await enter(user, TEXT);
  await user.dblClick(sendButton());
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(onSend).not.toHaveBeenCalled();
  await user.dblClick(noticeButton(OWN_SEND_CONFIRM));
  expect(onSend).toHaveBeenCalledTimes(1);
});

test('the notice is shown on every press of Send on this screen, never remembered', async () => {
  const user = userEvent.setup();
  const { onSend } = setup();
  await enter(user, TEXT);
  for (let i = 0; i < 3; i++) {
    await user.click(sendButton());
    expect(notice()).toBeInTheDocument();
    await user.click(noticeButton(OWN_SEND_BACK));
  }
  expect(onSend).not.toHaveBeenCalled();
  // A screen opened again (as after "Not quite, let me fix it") asks again too.
  cleanup();
  const again = setup({ initial: TEXT });
  await user.click(sendButton());
  expect(notice()).toBeInTheDocument();
  expect(again.onSend).not.toHaveBeenCalled();
});

test('Send needs nothing loaded', async () => {
  const user = userEvent.setup();
  const { onSend } = setup();
  // Enabled as soon as there is enough text: nothing to wait for.
  await enter(user, TEXT);
  expect(sendButton()).toBeEnabled();
  await user.click(sendButton());
  await user.click(noticeButton(OWN_SEND_CONFIRM));
  expect(onSend).toHaveBeenCalledWith({ text: TEXT });
  await new Promise((r) => setTimeout(r, 20));
  expect(vocabulary.imports).toBe(0);
});

test('a text can reach the reading only through the notice', () => {
  const p = new ScriptedProvider([]);
  const catalog = catalogOf(testContent());
  // @ts-expect-error a plain string, such as the learner's raw text, is not a confirmed text, so it cannot be read
  const plain = () => readOwn(p, catalog, 'Our customer wants out of the agreement early.', null as never);
  const confirmed = () => readOwn(p, catalog, asConfirmed('Our customer wants out of the agreement early.'), null as never);
  expect(typeof plain).toBe('function');
  expect(typeof confirmed).toBe('function');
  // @ts-expect-error the reading screen takes only a confirmed text
  const screenOf = () => <OwnRead provider={p} catalog={catalog} text="typed" onRight={() => {}} onFix={() => {}} onCancel={() => {}} />;
  expect(typeof screenOf).toBe('function');
  // @ts-expect-error what this screen sends is only a confirmed text
  const sent: OwnSend = { text: 'typed' };
  const ok: OwnSend = { text: asConfirmed('typed') };
  expect([sent, ok].length).toBe(2);
  const needConfirmed = (_c: Confirmed) => {};
  // @ts-expect-error a plain string is not a Confirmed
  needConfirmed('some raw text');
  needConfirmed(asConfirmed('some raw text'));
});

describe('only the notice makes a confirmed text', () => {
  const SRC = join(import.meta.dirname, '..', '..');
  const NOTICE = join('ui', 'own', 'SendNotice.tsx');
  /** The test kits under src/ today, by path: exactly these are skipped, so no shipped file can be skipped by its name. */
  const TEST_KITS = [join('engine', 'own', 'own-test-kit.ts'), join('ui', 'session', 'session-test-kit.tsx'), join('ui', 'own', 'finished-test-kit.tsx')];
  /** Every shipped source file under `root`: tests, the listed test kits and the frozen test content left out. */
  const shipped = (root: string, dir = root): [string, string][] =>
    readdirSync(dir).flatMap((name): [string, string][] => {
      const p = join(dir, name);
      const f = relative(root, p);
      if (statSync(p).isDirectory()) return f === 'test-content' ? [] : shipped(root, p);
      if (!/\.(?:tsx?|mts|jsx?)$/.test(name) || /\.test\.(?:tsx?|mts|jsx?)$/.test(name) || TEST_KITS.includes(f)) return [];
      return [[f, readFileSync(p, 'utf8')]];
    });
  // A tripwire, not a wall: a type cast cannot be prevented, only caught where it is written. `as Confirmed` (and so
  // `as unknown as Confirmed`) and `<Confirmed>` before an expression, across white space and line breaks.
  const CASTS = [/\bas\s+Confirmed\b/g, /(?<![\w$.)\]>])<\s*Confirmed\s*>/g];
  /** What the scan finds under `root`: each shipped file with a cast to Confirmed (the notice's one cast aside), and the
   * notice's module if it exports anything named confirm. */
  const breaches = (root: string): string[] =>
    shipped(root).flatMap(([f, src]) => {
      const casts = CASTS.reduce((n, re) => n + (src.match(re)?.length ?? 0), 0);
      const found: string[] = [];
      if (casts > (f === NOTICE ? 1 : 0)) found.push(`${f}: cast`);
      if (f === NOTICE && /export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?|const|let|var)\s+confirm\b|export\s*(?:type\s*)?\{[^}]*\bconfirm\b[^}]*\}|export\s+default\s+confirm\b/.test(src))
        found.push(`${f}: exports confirm`);
      return found;
    });

  test("no file but the notice's own can reach confirm", () => {
    expect(Object.keys(NoticeModule)).not.toContain('confirm');
    expect(breaches(SRC)).toEqual([]);
    // The notice still makes its one confirmed text itself.
    expect(readFileSync(join(SRC, NOTICE), 'utf8')).toMatch(/onSend\(confirm\(text\)\)/);
  });

  test('a cast to Confirmed in shipped code is caught', () => {
    const root = mkdtempSync(join(tmpdir(), tempPrefix('app')));
    try {
      const plant = (f: string, src: string) => {
        mkdirSync(join(root, dirname(f)), { recursive: true });
        writeFileSync(join(root, f), src);
      };
      plant(NOTICE, readFileSync(join(SRC, NOTICE), 'utf8'));
      plant('a/as.ts', "export const a = 'typed' as\n  Confirmed;\n");
      plant('a/unknown.mts', "export const b = 'typed' as unknown\n  as Confirmed;\n");
      plant('a/angle.js', 'export const c = <\n  Confirmed\n>"typed";\n');
      plant('a/as.tsx', "export const d = ('typed' as Confirmed);\n");
      plant('a/as.jsx', "export const e = 'typed' as Confirmed;\n");
      // Named like a kit, but not one of the listed kits: scanned.
      plant('a/shipped-test-kit.ts', "export const f = 'typed' as Confirmed;\n");
      // Not casts: a generic argument and the type itself.
      plant('a/fine.ts', "export type X = Array<Confirmed>;\nexport const g = new Set<Confirmed>();\n");
      expect(breaches(root).sort()).toEqual(
        ['a/angle.js: cast', 'a/as.jsx: cast', 'a/as.ts: cast', 'a/as.tsx: cast', 'a/shipped-test-kit.ts: cast', 'a/unknown.mts: cast'].map((x) => x.replaceAll('/', sep)),
      );
      // The notice exporting confirm again, by any of the ways an export is written.
      for (const line of ['export function confirm(t: string) {}', 'export { confirm };', 'export { confirm as approve };', 'export const confirm = 1;']) {
        plant(NOTICE, `${readFileSync(join(SRC, NOTICE), 'utf8')}\n${line}\n`);
        expect(breaches(root)).toContain(`${NOTICE}: exports confirm`);
      }
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  test('the helper tests use is in a test kit and never ships', () => {
    const kit = join('engine', 'own', 'own-test-kit.ts');
    expect(TEST_KITS).toContain(kit);
    const src = readFileSync(join(SRC, kit), 'utf8');
    expect(src).toMatch(/export const asConfirmed = /);
    // The kit reads the tests' frozen content and the whole-set reader, whose markers the bundle check refuses in any
    // built file: a build that took the kit in would fail.
    expect(src).toMatch(/from '@\/test-content'/);
    expect(src).toMatch(/from '@\/content\/whole-set'/);
    const check = readFileSync(join(SRC, '..', 'scripts', 'check-bundle.mjs'), 'utf8');
    expect(check).toContain(`'${TEST_CONTENT_MARKER}'`);
    expect(check).toContain(`'${WHOLE_SET_MARKER}'`);
    // And nothing shipped imports it.
    const importsKit = /(?:from\s*|import\s*\(\s*|import\s+)['"][^'"]*own-test-kit(?:\.[mc]?[jt]sx?)?['"]/;
    expect(shipped(SRC).filter(([, s]) => importsKit.test(s)).map(([f]) => f)).toEqual([]);
    expect(importsKit.test("import { asConfirmed } from '@/engine/own/own-test-kit.ts';")).toBe(true);
  });
});

test('the screen names the provider and the model the text will go to, and shows that provider’s notice', () => {
  const cases: [Provider, boolean | null, string, string, string | null][] = [
    [throwing('anthropic', 'claude-opus-x'), null, 'Anthropic', 'claude-opus-x', ANTHROPIC_NOTICE],
    [throwing('ollama', 'qwen3:14b'), false, 'Ollama', 'qwen3:14b', OLLAMA_LOCAL_NOTICE],
    [throwing('ollama', 'glm-5.3-flash:cloud'), true, 'Ollama', 'glm-5.3-flash:cloud', OLLAMA_CLOUD_NOTICE],
    [throwing('ollama', 'mystery:1b'), null, 'Ollama', 'mystery:1b', OLLAMA_CHOICE_NOTICE],
  ];
  const notices = [ANTHROPIC_NOTICE, OLLAMA_LOCAL_NOTICE, OLLAMA_CLOUD_NOTICE, OLLAMA_CHOICE_NOTICE];
  for (const [provider, remote, name, model, n] of cases) {
    const { unmount } = render(<OwnPaste provider={provider} remote={remote} onSend={() => {}} onCancel={() => {}} />);
    expect(screen.getByText(`This text will be sent to ${name}, model ${model}.`)).toBeInTheDocument();
    expect(screen.getByText(n!)).toBeInTheDocument();
    for (const other of notices.filter((x) => x !== n)) expect(screen.queryByText(other)).toBeNull();
    unmount();
  }
});

test('no copy on the screen says nothing leaves the computer', async () => {
  const user = userEvent.setup();
  setup({ provider: throwing('ollama', 'qwen3:14b'), remote: false });
  await enter(user, TEXT);
  await user.click(sendButton());
  expect(document.body.textContent).not.toMatch(/nothing (ever )?leaves|never leaves|stays on (this|your) (computer|device)/i);
});

test('under forty characters Send is disabled and the line says why', async () => {
  const user = userEvent.setup();
  setup();
  const send = sendButton();
  expect(send).toBeDisabled();
  expect(screen.getByText('Add a little more so the mentor has something to work with.')).toBeInTheDocument();
  expect(send).toHaveAccessibleDescription(/Add a little more/);
  await enter(user, 'x'.repeat(OWN_TEXT_MIN - 1));
  expect(send).toBeDisabled();
  expect(send).toHaveAccessibleDescription(/Add a little more/);
  await user.click(send);
  expect(notice()).toBeNull();
});

describe('the too-short rule counts the text as typed', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
  test('29 words keep Send disabled, with the line; 30 enable it', async () => {
    const user = userEvent.setup();
    setup();
    const send = sendButton();
    await enter(user, words(OWN_READ_MIN_WORDS - 1));
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('Add a little more so the mentor has something to work with.');
    await user.type(screen.getByRole('textbox'), ' last');
    expect(send).toBeEnabled();
    expect(screen.queryByText('Add a little more so the mentor has something to work with.')).toBeNull();
  });
  test('names, amounts and addresses count as the words they are as typed', async () => {
    const user = userEvent.setup();
    // 30 words as typed ("$2.4" is two, the email three); a preview's placeholders would have made it fewer.
    const head = 'Priya Raman wants $2.4 million and wrote from priya@brightwell.example about';
    const t = `${head} ${words(OWN_READ_MIN_WORDS - wordCount(head))}`;
    expect(wordCount(t)).toBe(OWN_READ_MIN_WORDS);
    const { onSend } = setup();
    await enter(user, t);
    expect(sendButton()).toBeEnabled();
    await user.click(sendButton());
    await user.click(noticeButton(OWN_SEND_CONFIRM));
    expect(onSend.mock.calls[0][0].text).toBe(t);
  });
  test('spaces alone do not count toward the forty', async () => {
    const user = userEvent.setup();
    setup();
    await enter(user, ' '.repeat(60));
    expect(sendButton()).toBeDisabled();
  });
});

test('three thousand characters, one line, and a text with no capital letter all work', async () => {
  const user = userEvent.setup();
  const { onSend } = setup();
  await enter(user, 'the customer wants out of the contract early. '.repeat(80));
  const box = screen.getByRole('textbox') as HTMLTextAreaElement;
  expect(box.value.length).toBe(OWN_TEXT_MAX);
  expect(screen.getByText(`${OWN_TEXT_MAX} / ${OWN_TEXT_MAX}`)).toBeInTheDocument();
  await user.click(sendButton());
  await user.click(noticeButton(OWN_SEND_CONFIRM));
  expect(onSend.mock.calls[0][0].text).toBe(box.value);
});

test('a starting text is shown', () => {
  setup({ initial: TEXT });
  expect(screen.getByRole('textbox')).toHaveValue(TEXT);
  expect(sendButton()).toBeEnabled();
});

test('focus starts on the heading', () => {
  setup();
  expect(screen.getByRole('heading', { name: 'Bring your own' })).toHaveFocus();
});

test('the cap never cuts a character in half', async () => {
  const user = userEvent.setup();
  const text = 'a'.repeat(OWN_TEXT_MAX - 1) + '😀' + 'b';
  expect(capText(text)).toBe('a'.repeat(OWN_TEXT_MAX - 1));
  expect(capText('a'.repeat(OWN_TEXT_MAX - 2) + '😀' + 'b')).toBe('a'.repeat(OWN_TEXT_MAX - 2) + '😀');
  setup();
  await enter(user, text);
  const box = screen.getByRole('textbox') as HTMLTextAreaElement;
  expect(box.value).toBe('a'.repeat(OWN_TEXT_MAX - 1));
  expect(box.value).not.toMatch(/[\ud800-\udbff]$/);
});

test('a paste over the cap says only the first 3,000 characters are kept, politely, and nothing is said under it', async () => {
  const user = userEvent.setup();
  setup();
  const status = () => screen.getAllByRole('status').find((e) => e.className.includes('text-xs'))!;
  await enter(user, 'a'.repeat(OWN_TEXT_MAX - 5));
  expect(screen.queryByText('Only the first 3,000 characters are kept.')).toBeNull();
  await user.paste('b'.repeat(50));
  expect(screen.getByText('Only the first 3,000 characters are kept.')).toBeInTheDocument();
  expect(status()).toHaveTextContent('Only the first 3,000 characters are kept.');
});

test('the notice can be confirmed and left from the keyboard, and Escape goes back', async () => {
  const user = userEvent.setup();
  const { onSend } = setup();
  await enter(user, TEXT);
  sendButton().focus();
  // Enter on Send opens the notice and puts focus inside it, not on its Send: a second Enter sends nothing.
  await user.keyboard('{Enter}');
  expect(notice()!.contains(document.activeElement)).toBe(true);
  await user.keyboard('{Enter}');
  expect(onSend).not.toHaveBeenCalled();
  // Escape goes back, with focus on Send.
  await user.keyboard('{Escape}');
  expect(notice()).toBeNull();
  expect(sendButton()).toHaveFocus();
  // Again, and this time Tab to the notice's Send and Enter.
  await user.keyboard('{Enter}');
  for (let i = 0; i < 4 && document.activeElement?.textContent !== OWN_SEND_CONFIRM; i++) await user.tab();
  expect(document.activeElement).toBe(noticeButton(OWN_SEND_CONFIRM));
  await user.keyboard('{Enter}');
  expect(onSend).toHaveBeenCalledWith({ text: TEXT });
});

test('while the notice is open the screen behind it takes no input', async () => {
  const user = userEvent.setup();
  setup();
  await enter(user, TEXT);
  await user.click(sendButton());
  const behind = screen.getByRole('heading', { name: 'Bring your own', hidden: true });
  expect(behind.closest('[inert]')).not.toBeNull();
  expect(screen.getByRole('dialog').closest('[inert]')).toBeNull();
  await user.click(noticeButton(OWN_SEND_BACK));
  await waitFor(() => expect(document.querySelectorAll('[inert]')).toHaveLength(0));
});

describe('the draft', () => {
  test('is reported with the current text after typing, and not when nothing changed', async () => {
    const user = userEvent.setup();
    const onDraft = vi.fn<(d: OwnDraft) => void>();
    const { rerender } = render(<OwnPaste provider={ANTH} remote={null} onSend={() => {}} onCancel={() => {}} onDraft={onDraft} />);
    expect(onDraft).not.toHaveBeenCalled();
    await enter(user, TEXT);
    expect(onDraft).toHaveBeenLastCalledWith({ raw: TEXT });
    expect(Object.keys(onDraft.mock.lastCall![0])).toEqual(['raw']);
    const n = onDraft.mock.calls.length;
    rerender(<OwnPaste provider={ANTH} remote={null} onSend={() => {}} onCancel={() => {}} onDraft={onDraft} />);
    await user.click(screen.getByRole('heading', { name: 'Bring your own' }));
    await user.click(sendButton());
    await user.click(noticeButton(OWN_SEND_BACK));
    expect(onDraft).toHaveBeenCalledTimes(n);
  });
});
