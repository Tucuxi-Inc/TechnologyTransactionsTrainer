// The Terms of use (M4 Task 7, Q11). Approved by the lead as counsel, 2026-12-02: TL1, T0 and T1 to T22, word for word.
// 2026-12-03: the source licence sentence names CC BY-NC 4.0 in place of the earlier noncommercial licence, approved by the lead as written.
// 2026-12-07: draft triage's wording (TL1, What you may do, What you may not do, What it is not, Who owns it, Your provider), approved
// by the lead as written ("Yes, approved as written").
// This file and privacy.ts are the one source of the text: the app shows it (the agreement screen, #terms, Settings' "Legal and
// about"), and Task 8 renders it to legal/*.md. Change a word only by changing TERMS_VERSION too, so that everyone is asked again,
// and set `approvedOn` back to null until the lead marks the new text: the release check refuses while it is null.
// A paragraph that holds a list gives its items on lines of their own, each starting "\n- ", after its opening words.

/** The text's version: the date the lead approved it. A stored agreement to any other version is asked for again. */
export const TERMS_VERSION = '2026-12-07';

/** The two texts' names, as Welcome has shown them since M1: its links, the pages' headings, and Settings' links. Not new copy. */
export const TERMS_TITLE = 'Terms of use';
export const PRIVACY_TITLE = 'Privacy notice';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

/** T0: the first line of the terms, shown in bold, and again at the top of the agreement screen, above TL1. */
export const TERMS_NOTICE =
  'IMPORTANT: NOT LEGAL ADVICE. The Technology Transactions Trainer is an educational tool for practising professional judgment. It does not provide legal advice, and nothing in it is a substitute for advice from a qualified lawyer licensed where you practise. Using the app does not create an attorney-client relationship, or any other professional relationship, between you and Tucuxi, Inc. or between you and anyone else. Do not rely on anything in the app for any real legal matter.';

/** TL1: the lead line of the agreement screen, under T0. */
export const TERMS_LEAD =
  'The Technology Transactions Trainer is free to use on these terms. In short: it is yours for your own personal, non-commercial, educational use, including to educate yourself on real work, but not to produce work product for anyone else; it is not legal advice; what you send goes to the provider you choose, under your agreement with them; it is provided as it is, with no warranty; and Tucuxi is not liable for what comes of using it. You must be 18 or older. Tucuxi collects no personal information through the app; the privacy notice follows the terms below. Please read them.';

export const TERMS: { version: string; approvedOn: string | null; notice: string; sections: LegalSection[] } = {
  version: TERMS_VERSION,
  approvedOn: '2026-12-07',
  notice: TERMS_NOTICE,
  sections: [
    {
      heading: 'What this is',
      paragraphs: [
        'The Technology Transactions Trainer is software made by Tucuxi, Inc. ("Tucuxi"). This agreement is between you and Tucuxi. By choosing "I agree" you accept it. If you do not agree, do not use the app.',
        'You must be 18 or older to use the app.',
      ],
    },
    {
      heading: 'What you may do',
      paragraphs: [
        'Tucuxi lets you use the app, free of charge, for your own personal, non-commercial, educational use: to practise, to learn, and to try it out. That includes educating yourself on real work, paid or pro bono, by bringing a real document or question into the app. This permission is yours alone, can be withdrawn, and cannot be passed on or sold.',
        'Where your own education ends and your duties begin is for you to decide: your duties of confidentiality and privilege to your client, your employer and anyone else, including whether the provider you choose meets them.',
        "The app's source is published under the Creative Commons Attribution-NonCommercial 4.0 International licence (CC BY-NC 4.0). That licence, not this agreement, governs what you may do with the source itself.",
      ],
    },
    {
      heading: 'What you may not do',
      paragraphs: [
        'You may not:\n- use the app, or anything it produces, to generate work product that is provided to anyone else, such as a client or an employer, for any kind of consideration. Use the app to inform and educate yourself, and produce your work product without its output;\n- sell, rent or charge for the app or for access to it;\n- use it to provide a service to others for a fee;\n- remove this notice or any credit;\n- use it to break the law or to harm anyone.',
        "Use beyond what is described here, for example by a business, in a product, or to train others for a fee, needs Tucuxi's written permission, and Tucuxi may charge for it.",
      ],
    },
    {
      heading: 'Who owns it',
      paragraphs: [
        'The app, its code, its design, its words and its name belong to Tucuxi or to those who licensed them to Tucuxi. This agreement gives you permission to use the app and nothing more. All rights not given here are kept.',
        "Some parts were made by others and come under their own terms, which apply to those parts. They are listed in the app's notices.",
        "What you write in the app is yours, and a document you upload stays whoever's it was. Both stay on your device unless you choose to send them to a provider or to export them.",
      ],
    },
    {
      heading: 'What it is not',
      paragraphs: [
        'Tucuxi is not a law firm. The app gives no legal advice. Using it does not create an attorney-client relationship between you and Tucuxi, or between you and anyone else.',
        "The app is practice with an AI mentor built from an expert's reviewed habits. Its scenarios are invented or generated, and they may be wrong on the law. Its feedback is written by an AI model and may be wrong. Do not rely on anything in it for a real matter: use it to inform your own thinking, and check the current law where you practise.",
        'The app does not measure your competence, and nothing in it is a certification, an assessment for any employer, or a statement about your fitness to practise.',
      ],
    },
    {
      heading: 'Your provider, and your confidentiality',
      paragraphs: [
        "The mentor works only through a provider you choose: Anthropic, or Ollama, with a model on this computer or in Ollama's cloud. What you send goes to that provider under your own agreement with them, not under this one. That includes how long they keep it and whether they use it. Checking their terms is your responsibility.",
        "If you bring a real matter into the app, protecting confidentiality and legal privilege is your responsibility, not Tucuxi's. The app does not remove names or details from what you write.",
        'A document you upload is sent only after the app shows where it will go and you confirm you may share it. Whether you may is for you to decide, under your duties to your employer, your client and anyone else.',
      ],
    },
    {
      heading: 'No warranty',
      paragraphs: [
        'THE APP IS PROVIDED "AS IS" AND "AS AVAILABLE", WITH ALL FAULTS. TO THE FULLEST EXTENT THE LAW ALLOWS, TUCUXI MAKES NO WARRANTY OF ANY KIND, EXPRESS, IMPLIED OR STATUTORY. THAT INCLUDES ANY WARRANTY OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, NON-INFRINGEMENT, ACCURACY OR UNINTERRUPTED USE. Your saved sessions may stop opening when the app changes. Tucuxi need not support, maintain or continue the app.',
      ],
    },
    {
      heading: 'Limit of liability',
      paragraphs: [
        'TO THE FULLEST EXTENT THE LAW ALLOWS, TUCUXI AND ITS OFFICERS, EMPLOYEES AND AGENTS WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES, OR FOR ANY LOSS OF DATA, PROFIT, GOODWILL OR USE, ARISING FROM OR RELATED TO THE APP OR THIS AGREEMENT, HOWEVER CAUSED AND ON ANY THEORY, EVEN IF TOLD SUCH DAMAGES WERE POSSIBLE. YOU USE THE APP AT YOUR OWN RISK. IF, DESPITE THIS, TUCUXI IS FOUND LIABLE, ITS TOTAL LIABILITY WILL NOT EXCEED WHAT YOU PAID TUCUXI FOR THE APP, WHICH IS NOTHING.',
        'Some places do not allow some of these limits. Where that is so, they apply only as far as the law of your place allows, and the rest of this agreement stands.',
      ],
    },
    {
      heading: 'Indemnity',
      paragraphs: [
        "You agree to defend, indemnify and hold harmless Tucuxi and its officers, employees and agents from any claim, loss, liability or expense, including reasonable lawyers' fees, arising from your use of the app, from what you send to a provider, or from your breach of this agreement.",
      ],
    },
    {
      heading: 'Ending and changing',
      paragraphs: [
        'This agreement ends if you break it, and Tucuxi may end it or withdraw the app at any time. When it ends, stop using the app. The sections on ownership, warranty, liability and indemnity go on applying.',
        'Tucuxi may change these terms. When it does, the app will show the new terms and ask again before it can be used. What you have stored stays on your device.',
      ],
    },
    {
      heading: 'Law and courts',
      paragraphs: [
        'This agreement is governed by the laws of the State of California, without regard to its rules on conflicts of law. Any dispute arising from the app or this agreement will be brought only in the state or federal courts located in California, and you and Tucuxi each accept the jurisdiction of those courts.',
        'The privacy notice says what the app keeps and what it does not collect. This agreement and that notice are the whole agreement between you and Tucuxi about the app.',
      ],
    },
  ],
};

/**
 * What the release check (Task 15) reads: true only when both texts carry the date the lead approved them. A text whose
 * `approvedOn` is null has not been approved, and the release is refused.
 */
export function legalApproved(texts: { approvedOn: string | null }[]): boolean {
  return texts.length > 0 && texts.every((t) => typeof t.approvedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.approvedOn));
}
