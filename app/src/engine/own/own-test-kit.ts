// Test support for the tests of a session on the learner's own scenario, imported by tests only: a text as it was
// sent, the reading the learner confirmed, a plan the device accepts, the scenario they make on the frozen cards, and
// sessions built with the engine at the start of a stage. Nothing the app ships imports it.
import type { Level, Scenario } from '@/content/schema';
import { toReflect } from '@/engine/advise';
import { nextPoint, openPoint, pressHelp } from '@/engine/analyse';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import type { Confirmed } from '@/engine/own/confirmed';
import type { BroughtIn } from '@/engine/own/read';
import { assembleOwn, type OwnPlan } from '@/engine/own/plan';
import type { Reading } from '@/engine/own/read';
import type { Target } from '@/engine/picker';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { testContent } from '@/test-content';

export const ownContent = testContent();
export const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
/**
 * A test's text as if the learner had confirmed it through the notice. Only tests and test kits may make one this way:
 * the app makes one only in the notice (`confirm`, private to `ui/own/SendNotice.tsx`). This file is a test kit and never
 * ships (it reads the tests' frozen content, which the bundle check refuses).
 */
export const asConfirmed = (text: string): Confirmed => text as Confirmed;

/** The learner's text as typed and confirmed through the notice. */
export const TEXT: Confirmed = asConfirmed(
  'Our customer wants to end the services agreement early because the vendor missed two delivery dates. ' +
    'The sales lead asks whether we can let them out without a fee before the quarter closes.',
);

/**
 * Three own texts as a learner types them, in invented words, each holding names, a company, an amount and a date; for
 * each, lines a mentor might write that repeat what the text holds (`repeats`, which the check accepts) and lines that
 * bring in a name, an amount or a date it does not hold (`bringsIn`, with the kind the check gives). The same fact
 * written another way than the text writes it ("$184,500.00", "3/1/2027") is not among the repeats: the check refuses
 * those, and that is reported to the design session, not settled here.
 */
export const RAW_TEXTS: { text: string; repeats: string[]; bringsIn: [string, Exclude<BroughtIn, null>][] }[] = [
  {
    text:
      'Marisol Quenneville, general counsel at Tavrelle Systems, asks us to review the renewal of their hosting agreement with Orbisk Ltd. ' +
      "Orbisk wants to raise the annual fee to $184,500 from March 1, 2027, and Marisol's team has until February 12 to object. " +
      'The business lead, Desmond Achterberg, wants to know whether we can push back on the increase.',
    repeats: [
      'Marisol Quenneville asks for a review of the renewal.',
      "Quenneville's team has until February 12 to object.",
      "Tavrelle Systems' hosting agreement is up for renewal.",
      "Orbisk's increase starts on March 1, 2027.",
      'Desmond Achterberg wants to push back on $184,500.',
      'The increase starts on 1 March 2027, and Achterberg wants to push back.',
    ],
    bringsIn: [
      ['Lucan Ferreby asks for a review of the renewal.', 'name'],
      ['The fee would rise to $212,000.', 'number'],
      ['The objection is due by April 9.', 'number'],
    ],
  },
  {
    text:
      'Our client Brannoch Labs is buying a data set from Feyhollow Analytics for two hundred thousand dollars. ' +
      "Feyhollow's founder, Ilse Varnadoe, sent a term sheet on 14 October 2026 that caps liability at 1.5 times the fees. " +
      'Our deal lead, Tomasz Hrebenyk, asks whether we should accept the cap before the board meets next Tuesday.',
    repeats: [
      "Brannoch Labs' purchase from Feyhollow Analytics is the matter.",
      "Varnadoe's term sheet caps liability at 1.5 times the fees.",
      'Ilse Varnadoe sent the term sheet on October 14, 2026.',
      'Tomasz Hrebenyk asks whether to accept the cap before Tuesday.',
      'The price is $200,000.',
    ],
    bringsIn: [
      ['Petra Lindqvist sent a term sheet.', 'name'],
      ['The price is $350,000.', 'number'],
      ['The board meets on Thursday.', 'date'],
    ],
  },
  {
    text:
      "Quillon Freight's procurement manager, Odessa Prewitt-Lang, wants to sign a three-year logistics software deal with Vantrell Inc. worth €2.4M. " +
      "The vendor's draft lets them change the service levels on 30 days' notice. Signature is planned for Friday, June 5. " +
      'Odessa asked whether she can sign it as is.',
    repeats: [
      "Ms. Prewitt-Lang's team wants to sign with Vantrell.",
      'Odessa wants to sign the €2.4 million deal with Vantrell, Inc. on June 5th.',
      'Quillon Freight plans to sign on Friday, June 5.',
      'The service levels can change on thirty days notice, over 3 years.',
    ],
    bringsIn: [
      ['Ronan Albescu wants to sign.', 'name'],
      ['The deal is worth €3.1M.', 'number'],
      ['Signature is planned for Monday, July 20.', 'number'],
    ],
  },
];

/**
 * A text as an own scenario stored before the text was sent as written held it: what the learner sent after the
 * on-device replacements, with placeholders in it.
 */
export const PLACEHOLDER_TEXT =
  'Company A wants to end the services agreement early because the vendor missed two delivery dates, and wants [amount] back. ' +
  'Name A, the sales lead, asks whether we can let them out without a fee before the quarter closes.';
export const READ: Reading = {
  thin: false,
  title: 'A customer wants out early',
  restated: 'A customer wants to end its services agreement early after missed delivery dates. The sales lead asks about letting them out without a fee.',
  stated: ['The vendor missed two delivery dates.'],
  counsel: [
    { word: 'what', question: 'What does the agreement say about ending early?', why: 'It sets what a fee-free exit gives up.' },
    { word: 'who', question: 'Who else relies on this customer staying?', why: 'They carry the cost of an early exit.' },
  ],
  audience: 'business colleague',
  sizing: { stakes: 2, complexity: 2, reversibility: 2, time: 2 },
  hypothetical: 'The customer has already found a new vendor.',
  cards: [{ id: 'who-else-is-affected', why: 'Others live with an early exit.' }],
  topic: null,
};
export const PLAN: OwnPlan = {
  p1: { question: 'Who will deal with the fallout once this customer is let out early?', label: 'Named those who live with the exit' },
  p2: { question: 'What is the quarter close tied to for the sales lead?', label: 'Asked what the deadline depends on' },
  p3: { question: 'What would have to be true to let the customer out without a fee?', label: 'Offered a conditional exit' },
};
export const TARGETS: Target[] = [
  { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: 'r' },
  { habit: 'why-now', criterion: 'what-date-is-for', reason: 'r' },
  { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: 'r' },
];

/** The own scenario these make, at `level`, with any field replaced. */
export const ownScenario = (level: Level = 'guided', over: Partial<Scenario> = {}): Scenario => ({
  ...assembleOwn({ text: TEXT, read: READ, targets: TARGETS, plan: PLAN, id: `own-${level}`, level, model: 'scripted', content: ownContent }),
  ...over,
});

/** The frozen content with this own scenario in it. */
export const withOwn = (s: Scenario = ownScenario()) => ownContent.withScenarios([s]);

/** An own session at the start of a stage, built with the engine (every point shown, at Analyze's end). */
export function ownAt(stage: 'frame' | 'analyse' | 'advise' | 'reflect', s: Scenario = ownScenario(), id = 'sess'): SessionState {
  const c = withOwn(s);
  let st = startSession(s, s.level, 1, id, TARGETS);
  if (stage === 'frame') return st;
  st = openPoint(toAnalyse(st, 2), c, 3);
  if (stage === 'analyse') return st;
  for (let i = 0; i < s.points.length; i++) st = nextPoint(pressHelp(st, c, 'show', 4), c, 5);
  if (stage === 'advise') return st;
  return toReflect({ ...st, draft: 'A short reply.', notes: ['A note on the draft.'] }, 6);
}

/** What a criterion of the frozen cards says. */
export const criterionOf = (i: number, s: Scenario = ownScenario()) =>
  ownContent.habit(s.points[i].habit).criteria.find((c) => c.id === s.points[i].target)!;
