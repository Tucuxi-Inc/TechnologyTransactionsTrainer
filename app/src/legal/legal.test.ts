// The Terms of use and the Privacy notice as text (M4 Task 7): every PRD §9.2 point is in the terms, the privacy notice says what
// the brief requires, the settled lines read as settled, and the release check refuses a text the lead has not approved.
import { PRIVACY } from './privacy';
import { legalApproved, PRIVACY_TITLE, TERMS, TERMS_LEAD, TERMS_NOTICE, TERMS_TITLE, TERMS_VERSION } from './terms';
import { TERMS_VERSION as ENGINE_TERMS_VERSION } from '@/engine/sample';
import { LICENCE_LINE } from '@/ui/copy-batch-1';

const all = (t: { sections: { paragraphs: string[] }[] }) => t.sections.flatMap((s) => s.paragraphs).join('\n');
const termsText = () => [TERMS.notice, all(TERMS)].join('\n');

/** PRD §9.2's fixed points, one required phrase each: drop the phrase and its point fails by name. */
const SECTION_9_2: Array<[point: string, phrase: string]> = [
  ['a personal, non-commercial licence', 'for your own personal, non-commercial use'],
  ['18 or older', 'You must be 18 or older to use the app.'],
  ['not a law firm', 'Tucuxi is not a law firm.'],
  ['no legal advice', 'The app gives no legal advice.'],
  ['no attorney-client relationship', 'Using it does not create an attorney-client relationship'],
  ['warranties disclaimed', 'TUCUXI MAKES NO WARRANTY OF ANY KIND'],
  ['liability limited', 'WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL'],
  ['indemnity', 'You agree to defend, indemnify and hold harmless Tucuxi'],
  ["the provider's own terms govern", 'What you send goes to that provider under your own agreement with them, not under this one.'],
  ["confidentiality and privilege are the user's", "protecting confidentiality and legal privilege is your responsibility, not Tucuxi's"],
  ['California law', 'governed by the laws of the State of California'],
];

test.each(SECTION_9_2)('every §9.2 point is present in the terms: %s', (_point, phrase) => {
  expect(termsText()).toContain(phrase);
});

test('the privacy notice says nothing is collected, where data and the key are kept, what goes to the provider, and what the web host sees', () => {
  const p = all(PRIVACY);
  expect(p).toContain('Tucuxi does not collect personal information from you through this app.');
  expect(p).toContain('The app keeps on your own device what it needs to work the next time:');
  expect(p).toContain("In the Mac app, your provider key is kept in your Mac's Keychain.");
  expect(p).toContain('In a browser there is no Keychain. Unless you choose Remember on this device, your key is kept in memory and is gone when the tab closes.');
  expect(p).toContain('encrypted under a passphrase you set');
  expect(p).toContain('what the mentor needs is sent only to that provider');
  expect(p).toContain('receives the internet address and browser details of the device asking for them');
});

test('the settled lines read as settled: T0 first, P6 and P20 as given', () => {
  expect(TERMS.notice).toBe(TERMS_NOTICE);
  expect(TERMS_NOTICE.startsWith('IMPORTANT: NOT LEGAL ADVICE.')).toBe(true);
  expect(TERMS_LEAD.startsWith('The Technology Transactions Trainer is free to use on these terms.')).toBe(true);
  const key = PRIVACY.sections.find((s) => s.heading === 'Your key')!;
  expect(key.paragraphs[1]).toBe('In a browser there is no Keychain. Unless you choose Remember on this device, your key is kept in memory and is gone when the tab closes.');
  const last = PRIVACY.sections.at(-1)!;
  expect(last.paragraphs.at(-1)).toBe('Questions about it can be sent to kevin@tucuxi.ai.');
  // H1 to H11 for the terms, H12 to H19 for the notice; T1 to T22 and P1 to P20.
  expect(TERMS.sections).toHaveLength(11);
  expect(PRIVACY.sections).toHaveLength(8);
  expect(TERMS.sections.flatMap((s) => s.paragraphs)).toHaveLength(22);
  expect(PRIVACY.sections.flatMap((s) => s.paragraphs)).toHaveLength(20);
  expect([TERMS_TITLE, PRIVACY_TITLE]).toEqual(['Terms of use', 'Privacy notice']);
});

test('the version is the date the lead approved the text, and the engine reads the same one', () => {
  expect(TERMS.version).toBe(TERMS_VERSION);
  expect(TERMS_VERSION).toBe('2026-12-03');
  expect(ENGINE_TERMS_VERSION).toBe(TERMS_VERSION);
  expect(TERMS.approvedOn).toBe('2026-12-03');
  expect(PRIVACY.approvedOn).toBe('2026-12-02');
});

test('the source licence is CC BY-NC 4.0, in the words the lead approved on 2026-12-03, and the licence it replaced is named nowhere', () => {
  const said = all(TERMS).split('\n');
  expect(said).toContain(
    "The app's source is published under the Creative Commons Attribution-NonCommercial 4.0 International licence (CC BY-NC 4.0). That licence, not this agreement, governs what you may do with the source itself.",
  );
  // The licence covers the source; the app's use is governed by the terms (the lead, 2026-12-03).
  expect(LICENCE_LINE).toBe(
    "The app's source code is published under the Creative Commons Attribution-NonCommercial 4.0 International licence (CC BY-NC 4.0). Your use of this app is governed by the terms you accepted.",
  );
  expect([termsText(), all(PRIVACY), LICENCE_LINE].join('\n')).not.toMatch(/Poly[F]orm|Required [N]otice/i); // bracketed, so this file does not name them either
});

describe('the release check (Task 15 reads legalApproved)', () => {
  test('both texts as approved pass it', () => {
    expect(legalApproved([TERMS, PRIVACY])).toBe(true);
  });
  test('approvedOn null fails the release check, for either text', () => {
    expect(legalApproved([{ ...TERMS, approvedOn: null }, PRIVACY])).toBe(false);
    expect(legalApproved([TERMS, { ...PRIVACY, approvedOn: null }])).toBe(false);
    expect(legalApproved([{ approvedOn: null }, { approvedOn: null }])).toBe(false);
    expect(legalApproved([])).toBe(false);
  });
});
