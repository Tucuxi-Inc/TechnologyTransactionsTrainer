// The word list the reading's check needs cannot be loaded: the app's own loader, with the build's chunk failing. The
// paste screen and its notice do not need it, so the send goes ahead; the reading screen then shows no reply, says so,
// and makes no call. Its own file, because the chunk fails for every test here. Every provider is scripted.
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { catalogOf } from '@/content/catalog';
import type { ReadReply } from '@/engine/own/read';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider, StructuredRequest } from '@/provider/types';
import { testContent } from '@/test-content';
import { OwnPaste } from './OwnPaste';
import { BACK_TO_TEXT, OWN_REPLY_UNCHECKED, OwnRead, READ_HEADING, STATED_HEADING } from './OwnRead';
import { OWN_SEND_CONFIRM, OWN_SEND_HEADING, type Confirmed } from './SendNotice';

// The build's word-list chunk: every import of it fails, and each attempt is counted.
const chunk = vi.hoisted(() => ({ imports: 0 }));
vi.mock('virtual:ttt-vocabulary', () => {
  chunk.imports++;
  throw new Error('the chunk could not be fetched');
});

const TEXT =
  'Our customer, Halvorsen Matting, wants to end the services agreement early because the vendor missed two delivery dates. ' +
  'The sales lead asks whether we can let them out without a fee before the quarter closes on March 31.';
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

/**
 * The paste screen, then the reading screen on the text the notice confirmed, each with the app's own loaders; "Back to
 * your text" returns to the paste screen holding the text as sent, as the app does (App.tsx keeps it as the draft).
 */
function Flow({ provider, onFix }: { provider: Provider; onFix: () => void }) {
  const [text, setText] = useState<Confirmed | null>(null);
  const [raw, setRaw] = useState('');
  if (text === null) {
    return <OwnPaste provider={provider} remote={null} initial={raw} onSend={(sent) => { setRaw(sent.text); setText(sent.text); }} onCancel={() => {}} />;
  }
  const back = () => {
    onFix();
    setText(null);
  };
  return <OwnRead provider={provider} catalog={catalogOf(testContent())} text={text} onRight={() => {}} onFix={back} onCancel={() => {}} />;
}

test('when the word list cannot be loaded the reading is not shown and the screen says so, and nothing was blocked before the send', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const scripted = new ScriptedProvider([{ purpose: 'read_own', reply: REPLY }]);
  const requests: StructuredRequest<unknown>[] = [];
  const provider: Provider = {
    id: scripted.id, model: scripted.model, listModels: () => scripted.listModels(), text: (r) => scripted.text(r),
    structured: (r) => {
      requests.push(r as StructuredRequest<unknown>);
      return scripted.structured(r);
    },
  };
  const onFix = vi.fn();
  const user = userEvent.setup();
  render(<Flow provider={provider} onFix={onFix} />);

  // Nothing before the send waits for the word list: the screen's Send and the notice's Send both work.
  await user.click(screen.getByRole('textbox'));
  await user.paste(TEXT);
  await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
  const notice = screen.getByRole('dialog', { name: OWN_SEND_HEADING });
  expect(chunk.imports).toBe(0);
  await user.click(within(notice).getByRole('button', { name: OWN_SEND_CONFIRM }));

  // The reading screen tried to load it, failed, and says so in the lead's sentence.
  const alert = await screen.findByRole('alert');
  expect(OWN_REPLY_UNCHECKED).toBe(
    "This page could not load what it needs to check the mentor's reply, so the reply is not shown. Reload the page to try again.",
  );
  expect(alert).toHaveTextContent(OWN_REPLY_UNCHECKED);
  expect(chunk.imports).toBeGreaterThan(0);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  // Nothing unchecked is shown: no reading, no line of it, nothing to confirm. And no call was made for a reply that
  // could not be checked.
  for (const t of [REPLY.title, REPLY.restated, ...REPLY.stated, REPLY.counsel[0].question, REPLY.hypothetical, REPLY.cards[0].why]) {
    expect(document.body.textContent).not.toContain(t);
  }
  expect(screen.queryByRole('heading', { name: READ_HEADING })).toBeNull();
  expect(screen.queryByRole('heading', { name: STATED_HEADING })).toBeNull();
  expect(screen.queryByRole('button', { name: "That's right" })).toBeNull();
  expect(requests).toEqual([]);
  expect(scripted.calls).toEqual([]);
  // The old line, which spoke of a check that no longer runs before the send, is not shown.
  expect(document.body.textContent).not.toMatch(/on-device check|nothing can be sent/);
  // The way back to the text, which holds it as typed.
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([BACK_TO_TEXT, 'Cancel']);
  expect(screen.getByRole('button', { name: BACK_TO_TEXT })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: BACK_TO_TEXT }));
  expect(onFix).toHaveBeenCalledTimes(1);
  // The round trip: the paste step is back, holding the text as typed, and its Send opens the notice again; nothing sent.
  expect(screen.getByRole('heading', { name: 'Bring your own' })).toBeInTheDocument();
  expect(screen.getByRole('textbox')).toHaveValue(TEXT);
  expect(screen.queryByRole('dialog', { name: OWN_SEND_HEADING })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
  expect(screen.getByRole('dialog', { name: OWN_SEND_HEADING })).toBeInTheDocument();
  expect(requests).toEqual([]);
  expect(scripted.calls).toEqual([]);
  warn.mockRestore();
});
