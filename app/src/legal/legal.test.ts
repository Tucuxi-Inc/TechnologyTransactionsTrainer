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
  ['a personal, non-commercial licence', 'for your own personal, non-commercial, educational use'],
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
  // H1 to H11 for the terms, H12 to H19 for the notice; T1 to T24 and P1 to P20.
  expect(TERMS.sections).toHaveLength(11);
  expect(PRIVACY.sections).toHaveLength(8);
  expect(TERMS.sections.flatMap((s) => s.paragraphs)).toHaveLength(24);
  expect(PRIVACY.sections.flatMap((s) => s.paragraphs)).toHaveLength(20);
  expect([TERMS_TITLE, PRIVACY_TITLE]).toEqual(['Terms of use', 'Privacy notice']);
});

test('the version is the date the lead approved the text, and the engine reads the same one', () => {
  expect(TERMS.version).toBe(TERMS_VERSION);
  expect(TERMS_VERSION).toBe('2026-12-07');
  expect(ENGINE_TERMS_VERSION).toBe(TERMS_VERSION);
  expect(TERMS.approvedOn).toBe('2026-12-07');
  expect(PRIVACY.approvedOn).toBe('2026-12-07');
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

test("the lead's draft-triage text of 2026-12-07 is in the terms and the privacy notice, word for word, and the lines it replaced are gone", () => {
  const terms = termsText().split('\n');
  const lead = TERMS_LEAD;
  expect(lead).toContain(
    'In short: it is yours for your own personal, non-commercial, educational use, including to educate yourself on real work, but not to produce work product for anyone else; it is not legal advice;',
  );
  const para = (heading: string, i: number) => TERMS.sections.find((s) => s.heading === heading)!.paragraphs[i];
  expect(para('What you may do', 0)).toBe(
    'Tucuxi lets you use the app, free of charge, for your own personal, non-commercial, educational use: to practise, to learn, and to try it out. That includes educating yourself on real work, paid or pro bono, by bringing a real document or question into the app. This permission is yours alone, can be withdrawn, and cannot be passed on or sold.',
  );
  expect(para('What you may do', 1)).toBe(
    'Where your own education ends and your duties begin is for you to decide: your duties of confidentiality and privilege to your client, your employer and anyone else, including whether the provider you choose meets them.',
  );
  expect(para('What you may not do', 0)).toContain(
    'You may not:\n- use the app, or anything it produces, to generate work product that is provided to anyone else, such as a client or an employer, for any kind of consideration. Use the app to inform and educate yourself, and produce your work product without its output;\n- sell,',
  );
  expect(para('What it is not', 1).endsWith('Do not rely on anything in it for a real matter: use it to inform your own thinking, and check the current law where you practise.')).toBe(true);
  expect(para('Who owns it', 2)).toBe(
    "What you write in the app is yours, and a document you upload stays whoever's it was. Both stay on your device unless you choose to send them to a provider or to export them.",
  );
  expect(TERMS.sections.find((s) => s.heading === 'Your provider, and your confidentiality')!.paragraphs.at(-1)).toBe(
    'A document you upload is sent only after the app shows where it will go and you confirm you may share it. Whether you may is for you to decide, under your duties to your employer, your client and anyone else.',
  );
  expect([lead, ...terms].join('\n')).not.toMatch(/non-commercial practice|for a real matter\. Check|What you write in the app is yours\. It stays/);

  const pp = (heading: string) => PRIVACY.sections.find((s) => s.heading === heading)!.paragraphs;
  expect(pp('What stays on your device')[0]).toContain(
    '\n- scenarios you brought yourself;\n- documents you upload, the text read from them, your triages and their issues lists;\n',
  );
  expect(pp('What stays on your device')[2].startsWith('**Export** saves all of it to a file wherever you choose, uploaded documents included. ')).toBe(true);
  expect(pp('What leaves your device')[1]).toBe(
    "Once you choose a provider, what the mentor needs is sent only to that provider: the scenario, your answers, your explanations, scenarios you bring yourself, and the text of documents and questions you bring to work through. It goes under that provider's terms and privacy policy. Tucuxi does not receive it.",
  );
  expect(pp('What leaves your device')).toContain(
    'Before a scenario you bring yourself is sent, the app shows a notice each time, naming the provider it will go to. A document you upload is read on your device, and its file is never sent. Before its text is first sent, the app shows a notice naming the provider and the model, and shows it again if either has changed before anything more is sent.',
  );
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
