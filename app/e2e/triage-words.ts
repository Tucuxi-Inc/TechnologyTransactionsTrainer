// What the learner types and chooses in the triage specs (e2e/triage-*.spec.ts), and what the scripted mentor says to them, shared with
// the unit test that replays the same triages through the engine (src/engine/triage/e2e-triage-scripts.test.ts), so the scripts'
// replies are checked against these very words and these very choices. Types only from the app: the end-to-end loader does not resolve
// the app's modules by value.
import type { DealContext, Issue, ProductContext } from '../src/engine/triage/types';

type Fields = Pick<Issue, 'call' | 'reason' | 'ask' | 'fallback' | 'undoable' | 'undoReason' | 'specialist' | 'cost'>;
const none: Fields = { call: null, reason: '', ask: '', fallback: '', undoable: null, undoReason: '', specialist: null, cost: '' };

export const WORDS = {
  draft: {
    file: 'msa-numbered.pdf',
    title: 'msa-numbered',
    /** The reading as corrected: the kind of agreement and a part's title, in the learner's words. */
    agreementAsCorrected: 'Master services agreement for analytics',
    partAsCorrected: 'Money, services and term',
    context: {
      side: 'customer',
      sideNote: '',
      needs: 'Weekly reports for the store teams.',
      value: 'About $80,000 a year.',
      poles: { stakes: 'high', leverage: 'even' },
    } satisfies DealContext,
    /** The sentences the context step shows for the two poles chosen (CONTEXT_SAYS). */
    stakesLine: 'A great deal rides on this for the company: the amount at stake and the exposure are large.',
    leverageLine: 'Neither side holds the leverage: each needs this deal about as much as the other does.',
    issues: [
      {
        title: 'The liability cap is low',
        area: 'liability',
        section: '9.2',
        quote: 'capped at the fees paid in the twelve months before the claim',
        call: 'trade',
        reason: 'Twelve months of fees will not cover a breach of our data.',
        ask: 'A separate, higher cap for breaches of our data.',
        fallback: 'Twenty-four months of fees for data breaches.',
      },
      {
        title: 'Ending only for breach',
        area: 'term_and_exit',
        section: '4.2',
        quote: 'Either party may terminate for a material breach not cured within thirty days of notice',
        call: 'fight',
        reason: 'We need a way out if the reports stop being useful.',
        ask: 'A right to end on ninety days notice.',
        fallback: 'A right to end at each renewal.',
      },
      {
        title: 'The services come as is',
        area: 'warranties',
        section: '7.2',
        quote: 'the Services are provided as is',
        call: 'fight',
        reason: 'The reports drive store orders, so they must be accurate.',
        ask: 'A promise that the reports are accurate.',
        fallback: 'A promise to fix errors within five days.',
      },
    ],
    coachAdded: 'What do you make of how either party may end the agreement in Section 4.2?',
    coachDone: 'Who will do this work on the other side, and what would you want to ask about their staff and subcontractors?',
    press: 'What in this deal makes the exposure on the cap one you would trade on?',
    pressReply: 'The cap is the one term the other side has said they will move on.',
    /** The habits the sort fixes on the cap's first call (habitsForIssue, on the frozen test content). */
    habits: ['who-else-is-affected', 'offer-a-yes-if'],
    depthQuestions: [
      'Who will carry the loss if a breach costs more than the cap?',
      'What is the timing of this deal tied to for the business?',
      'What would have to be true before we accept this cap?',
    ],
    depthAnswer: 'I think the store teams and finance would carry the loss above the cap.',
    depthAdvice: 'Not yet. I need to know what a breach of our data would cost before we accept this cap.',
    depthVariant: 'Then the cap is the place to trade the rest of the deal for.',
    revised: { reason: 'After working it through, the cap is worth a fight on its own.', ask: 'A cap of three times the fees for breaches of our data.' },
    /** What the hidden reading wrote (its areas' reasons): never on screen, never on the list, never in the export. */
    hidden: [
      'Hidden reading: ending the agreement turns on an uncured breach alone.',
      'Hidden reading: beyond the one promise, the services come with none.',
      'Hidden reading: the cap decides how much of a loss can be recovered.',
    ],
  },
  product: {
    file: 'prd-silent.docx',
    title: 'prd-silent',
    /** The document's own words for how data moves (what the feature collects): the only product question it answers. */
    dataFlow: "The feature collects the shopper's phone number, order number, delivery address and delivery times",
    context: {
      does: 'Texts shoppers as an online order ships, nears and arrives.',
      dataFlow: '',
      users: 'Shoppers who order online, and store staff.',
      aim: 'Fewer calls to stores asking where an order is.',
      stage: 'building',
      poles: {},
      audience: 'consumer',
      sector: 'general',
      sectorNote: '',
      regions: '',
      fromDoc: {},
    } satisfies ProductContext,
    passage: {
      title: 'Texts go to the number on the account',
      area: 'consumer',
      quote: "the app sends a text to the phone number on the shopper's account",
    },
    gap: {
      topic: 'Permission to receive texts',
      area: 'consumer',
      question: 'Have shoppers agreed to receive these texts, and where is that recorded?',
      fields: {
        ...none,
        call: 'change',
        reason: 'Texts sent without permission cannot be taken back.',
        ask: 'Ask shoppers to agree to order texts at checkout before any is sent.',
        undoable: false,
        undoReason: 'A text once sent cannot be unsent.',
        cost: 'About a week of work on checkout.',
      } satisfies Fields,
    },
    coachTexts: 'What would you want to ask the team about whether shoppers have given permission to receive these texts?',
    coachDismissed: 'What would you want to ask the team about where the data is kept, and for how long?',
    coachAfter: 'What would you want to ask the team about how the data will be used beyond these texts?',
    press: 'What would still let the team reach its aim, given about a week of work on checkout?',
    advice: 'Launch once shoppers agree to the texts at checkout. Until then, hold the texts.',
    hidden: ['Hidden reading: the phone number is personal data the texts depend on.'],
  },
  question: {
    text:
      'Harbor Retail wants to text a coupon to shoppers who walk past one of its stores, using the location from their phone. ' +
      'The team wants to launch the feature next month in every store. Shoppers would be texted at the number on their account. ' +
      'Can we launch it as planned?',
    facts: [
      'The team wants to text a coupon to shoppers who walk past a store.',
      'It would use the location from their phone.',
      'The team wants to launch next month in every store.',
    ],
    context: {
      does: 'Texts a coupon to shoppers who walk past a store.',
      dataFlow: "Location from the shopper's phone, and the number on the account.",
      users: 'Shoppers with the shopping app.',
      aim: 'More visits to stores.',
      stage: 'about_to_launch',
      poles: {},
      audience: 'consumer',
      sector: 'general',
      sectorNote: '',
      regions: '',
      fromDoc: {},
    } satisfies ProductContext,
    issue: {
      title: 'Texting shoppers who walk past',
      area: 'consumer',
      fact: 0,
      fields: {
        ...none,
        call: 'after_launch',
        reason: 'The coupon texts can launch first, and the permission flow can follow.',
        undoable: false,
        undoReason: 'Texts once sent cannot be unsent.',
        specialist: 'Which states need a shopper to agree before a marketing text is sent?',
      } satisfies Fields,
    },
    coachAdded: 'What would you want to ask the team about whether shoppers have given permission to receive these texts?',
    coachDone: 'What would you want to ask the team about where the data is kept, and for how long?',
    press: 'What makes it safe here to let this follow after launch, when data already collected stays collected?',
    pressReply: 'Nothing is collected until a shopper opts in, so the texts can wait for the flow.',
    advice: 'Not yet for the texts. Launch once shoppers agree to them in the app.',
    hidden: ['Hidden reading: location from a phone is personal data.'],
  },
} as const;
