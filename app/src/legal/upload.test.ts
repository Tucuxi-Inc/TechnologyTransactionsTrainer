import { expect, test } from 'vitest';
import { CHECK_THEIR_TERMS } from './provider-notice';
import { AWAITING_LEAD, UPLOAD_LEGAL } from './upload';
import { legalApproved } from './terms';

// The lead's text, approved 2026-12-07 ("Yes, approved as written"), held here character for character.
const NOTICE = (p: string) =>
  `Send a document only if you are allowed to share it. If it belongs to a client or your employer, or holds anyone's personal information, sending it to ${p} may need their permission, and confidentiality and privilege are yours to protect. Its text goes to ${p} a part at a time as you work through it, and with any depth session you start from it, under the terms you have in place with them. It is your responsibility to check their terms and decide whether they meet your requirements.`;

test('the upload notice is the lead text for each provider, and ends with the provider notices\' own sentence', () => {
  for (const p of ['Anthropic', 'Ollama']) {
    expect(UPLOAD_LEGAL.notice(p, 'some-model')).toBe(NOTICE(p));
    expect(UPLOAD_LEGAL.notice(p, 'some-model').endsWith(` ${CHECK_THEIR_TERMS}`)).toBe(true);
  }
});

test('the export line is in the first person, as the lead wrote it', () => {
  expect(UPLOAD_LEGAL.exportLine).toBe(
    'This issues list records my own calls, made while training with the Technology Transactions Trainer. The Trainer is an educational tool and gives no legal advice. Nothing in this list is legal advice from Tucuxi, Inc.',
  );
});

test('the delete line is the lead text', () => {
  expect(UPLOAD_LEGAL.deleteLine).toBe(
    'It does not reach anything already sent to your provider, which they keep under your terms with them, or any copy of the issues list you exported.',
  );
});

test('the upload text carries his approval date and no placeholder, so the release check passes it', () => {
  expect(UPLOAD_LEGAL.approvedOn).toBe('2026-12-07');
  expect(legalApproved([UPLOAD_LEGAL])).toBe(true);
  for (const t of [UPLOAD_LEGAL.notice('Anthropic', 'm'), UPLOAD_LEGAL.exportLine, UPLOAD_LEGAL.deleteLine]) expect(t).not.toContain(AWAITING_LEAD);
});
