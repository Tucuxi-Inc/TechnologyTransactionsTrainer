// The notice shown each time the learner sends their own text: its words (the lead's, character for character), the one
// sentence it shares with the two provider notices, and how a keyboard or screen-reader learner confirms or leaves it.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ANTHROPIC_NOTICE, CHECK_THEIR_TERMS, OLLAMA_CLOUD_NOTICE } from '@/legal/provider-notice';
import type { Provider } from '@/provider/types';
import {
  OWN_SEND_BACK,
  OWN_SEND_BODY,
  OWN_SEND_CONFIRM,
  OWN_SEND_HEADING,
  SendNotice,
  type Confirmed,
} from './SendNotice';

const SRC = join(import.meta.dirname, '..', '..');
const provider = (id: Provider['id']) => ({ id, model: 'some-model' }) as unknown as Provider;

function renderNotice(id: Provider['id'] = 'anthropic', text = 'What the learner typed, as typed.') {
  const onSend = vi.fn<(t: Confirmed) => void>();
  const onBack = vi.fn<() => void>();
  const view = render(<SendNotice provider={provider(id)} text={text} onSend={onSend} onBack={onBack} />);
  return { onSend, onBack, view, user: userEvent.setup() };
}

test("the notice's words are the lead's, character for character", () => {
  expect(OWN_SEND_HEADING).toBe('Before you send this');
  expect(OWN_SEND_BODY('Anthropic')).toBe(
    'Everything you enter here will be sent to Anthropic, under the terms you have in place with them. It is your responsibility to check their terms and decide whether they meet your requirements.',
  );
  expect(OWN_SEND_CONFIRM).toBe('Send');
  expect(OWN_SEND_BACK).toBe('Go back');
});

test("the notice's second sentence and the two provider notices' last sentence are one constant", () => {
  expect(CHECK_THEIR_TERMS).toBe('It is your responsibility to check their terms and decide whether they meet your requirements.');
  for (const name of ['Anthropic', 'Ollama']) expect(OWN_SEND_BODY(name).endsWith(` ${CHECK_THEIR_TERMS}`)).toBe(true);
  expect(ANTHROPIC_NOTICE.endsWith(` ${CHECK_THEIR_TERMS}`)).toBe(true);
  expect(OLLAMA_CLOUD_NOTICE.endsWith(` ${CHECK_THEIR_TERMS}`)).toBe(true);
  // One source, so the three cannot drift: the sentence is written once in the whole of src/ (tests aside), in legal/provider-notice.ts.
  const sentence = 'check their terms and decide';
  const holding = (function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return walk(p);
      if (!/\.tsx?$/.test(p) || /\.test\.tsx?$/.test(p)) return [];
      const n = readFileSync(p, 'utf8').split(sentence).length - 1;
      return n > 0 ? [`${relative(SRC, p)}: ${n}`] : [];
    });
  })(SRC);
  expect(holding).toEqual(['legal/provider-notice.ts: 1']);
});

test('the notice names the provider the text goes to, as the provider notices name it', () => {
  const cases: [Provider['id'], string][] = [
    ['anthropic', 'Anthropic'],
    ['ollama', 'Ollama'],
  ];
  for (const [id, name] of cases) {
    const { view } = renderNotice(id);
    const dialog = screen.getByRole('dialog', { name: OWN_SEND_HEADING });
    expect(dialog).toHaveAccessibleDescription(OWN_SEND_BODY(name));
    expect(screen.getByText(OWN_SEND_BODY(name))).toBeInTheDocument();
    view.unmount();
  }
});

test('the notice can be confirmed and left from the keyboard, and Escape goes back', async () => {
  // Focus moves into the dialog when it opens, and Tab stays inside it.
  const one = renderNotice('ollama', 'Typed by the learner.');
  const dialog = screen.getByRole('dialog', { name: OWN_SEND_HEADING });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(dialog.contains(document.activeElement)).toBe(true);
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await one.user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    seen.push(document.activeElement!.textContent!);
  }
  expect(new Set(seen)).toEqual(new Set([OWN_SEND_CONFIRM, OWN_SEND_BACK]));
  for (let i = 0; i < 3; i++) {
    await one.user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  }
  // Enter on Send confirms, with the text exactly as it was given.
  screen.getByRole('button', { name: OWN_SEND_CONFIRM }).focus();
  await one.user.keyboard('{Enter}');
  expect(one.onSend).toHaveBeenCalledTimes(1);
  expect(one.onSend).toHaveBeenCalledWith('Typed by the learner.');
  expect(one.onBack).not.toHaveBeenCalled();
  one.view.unmount();

  // Enter on Go back leaves, sending nothing.
  const two = renderNotice();
  screen.getByRole('button', { name: OWN_SEND_BACK }).focus();
  await two.user.keyboard('{Enter}');
  expect(two.onBack).toHaveBeenCalledTimes(1);
  expect(two.onSend).not.toHaveBeenCalled();
  two.view.unmount();

  // Escape goes back from wherever focus is in the dialog.
  const three = renderNotice();
  await three.user.keyboard('{Escape}');
  expect(three.onBack).toHaveBeenCalledTimes(1);
  expect(three.onSend).not.toHaveBeenCalled();
});

test('a key pressed as the notice opens does not send: focus starts on the notice, not on Send', () => {
  renderNotice();
  expect(document.activeElement).not.toBe(screen.getByRole('button', { name: OWN_SEND_CONFIRM }));
  expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
});

test('Send pressed twice sends once', async () => {
  const { onSend, user } = renderNotice();
  await user.dblClick(screen.getByRole('button', { name: OWN_SEND_CONFIRM }));
  expect(onSend).toHaveBeenCalledTimes(1);
});

describe('while the notice is open nothing behind it can be used', () => {
  /** The page as the app draws it: a header with Change provider, and the screen, with the notice opened over it. */
  function page() {
    const onChange = vi.fn();
    const onSend = vi.fn<(t: Confirmed) => void>();
    const onBack = vi.fn<() => void>();
    const view = render(
      <div>
        <header>
          <button type="button" onClick={onChange}>Change provider</button>
        </header>
        <main>
          <button type="button">Send to the mentor</button>
        </main>
        <SendNotice provider={provider('ollama')} text="Typed." onSend={onSend} onBack={onBack} />
      </div>,
    );
    return { onChange, onSend, onBack, view, user: userEvent.setup() };
  }
  const inert = (el: Element) => el.closest('[inert]') !== null;

  test('everything outside the notice is inert, the header and its Change provider included, and none of it once the notice goes', () => {
    const { view } = page();
    const change = screen.getByRole('button', { name: 'Change provider', hidden: true });
    expect(inert(change)).toBe(true);
    expect(inert(screen.getByRole('button', { name: 'Send to the mentor', hidden: true }))).toBe(true);
    expect(inert(screen.getByRole('dialog'))).toBe(false);
    view.unmount();
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
  });

  test('an element that was already inert before the notice opened is still inert after it closes', () => {
    const before = document.createElement('div');
    before.setAttribute('inert', '');
    document.body.appendChild(before);
    try {
      const { view } = page();
      expect(before).toHaveAttribute('inert');
      view.unmount();
      expect(before).toHaveAttribute('inert');
      // Only what the notice marked was released.
      expect([...document.querySelectorAll('[inert]')]).toEqual([before]);
    } finally {
      before.remove();
    }
  });

  test('Escape and Send each release what the notice marked, as Go back does', async () => {
    // The owner closes the notice when it is answered, as the paste screen does.
    function Owner({ onSend }: { onSend: () => void }) {
      const [open, setOpen] = useState(true);
      return (
        <div>
          <header>
            <button type="button">Change provider</button>
          </header>
          {open && (
            <SendNotice
              provider={provider('ollama')}
              text="Typed."
              onSend={() => {
                onSend();
                setOpen(false);
              }}
              onBack={() => setOpen(false)}
            />
          )}
        </div>
      );
    }
    for (const answer of ['Escape', 'Send', 'Go back'] as const) {
      const sent = vi.fn();
      const user = userEvent.setup();
      const view = render(<Owner onSend={sent} />);
      expect(document.querySelectorAll('[inert]').length).toBeGreaterThan(0);
      if (answer === 'Escape') await user.keyboard('{Escape}');
      else await user.click(screen.getByRole('button', { name: answer === 'Send' ? OWN_SEND_CONFIRM : OWN_SEND_BACK }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.querySelectorAll('[inert]')).toHaveLength(0);
      expect(sent).toHaveBeenCalledTimes(answer === 'Send' ? 1 : 0);
      view.unmount();
    }
  });

  test('focus that lands outside the notice goes back into it', async () => {
    page();
    const dialog = screen.getByRole('dialog');
    screen.getByRole('button', { name: OWN_SEND_BACK }).focus();
    // A click on the panel's text, or any stray blur, leaves focus on the page body.
    (document.activeElement as HTMLElement).blur();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    // And Escape is heard again from there.
  });

  test('a press on the notice outside its buttons keeps focus inside it', async () => {
    const { user } = page();
    const dialog = screen.getByRole('dialog');
    await user.click(screen.getByText(OWN_SEND_BODY('Ollama')));
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  test('Tab from the last button returns to the first control in the notice, and Shift+Tab from the first goes to the last', async () => {
    const { user } = page();
    screen.getByRole('button', { name: OWN_SEND_BACK }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: OWN_SEND_CONFIRM })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: OWN_SEND_BACK })).toHaveFocus();
  });
});
