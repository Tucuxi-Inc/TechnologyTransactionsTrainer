// Pinned behaviour, not wanted behaviour. These rows record what the check on model text in an own session
// (`broughtIn`, engine/own/read.ts) does on a learner's text as typed, in both directions, on the three invented texts of
// own-test-kit.ts (RAW_TEXTS). Each row is asserted as it stands today, so that a later change of the rule shows up as a
// changed pin. A row marked "wrongly refused" (a figure the text does hold, written another way) or "wrongly accepted"
// (a name recombined from the text's words, or a figure licensed by digits the text holds for something else) is a
// known limit, measured 2026-11-24 and sent to the design session, not a wanted result. Rows marked null are what the
// check is for. In the second table, "before" says what the same line got against the text with the placeholders the
// old paste screen made (computed once with the finder's preview, which is not run here); it is a note, not asserted.
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { vocabularyOf } from '@/engine/own/identify';
import { RAW_TEXTS } from '@/engine/own/own-test-kit';
import { broughtIn, type BroughtIn } from '@/engine/own/read';

const V = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const [T1, T2, T3] = RAW_TEXTS.map((r) => r.text);
type Limit = 'wrongly refused' | 'wrongly accepted' | null;

/** The mentor's line on a text, what the check gives today (null: accepted), and whether that is a known limit. */
const REPEATS_AND_INVENTIONS: [string, string, BroughtIn, Limit][] = [
  [T1, "Marisol Quenneville asks for a review of the renewal.", null, null],
  [T1, "Marisol's team has until February 12 to object.", null, null],
  [T1, "Quenneville's team has until February 12 to object.", null, null],
  [T1, "Tavrelle Systems wants the renewal reviewed.", null, null],
  [T1, "Tavrelle Systems' hosting agreement is up for renewal.", null, null],
  [T1, "Tavrelle's hosting agreement is up for renewal.", null, null],
  [T1, "Orbisk Ltd wants a higher fee.", null, null],
  [T1, "Orbisk Ltd. wants a higher fee.", null, null],
  [T1, "Orbisk's increase starts in March.", null, null],
  [T1, "Desmond Achterberg wants to push back.", null, null],
  [T1, "Achterberg wants to push back.", null, null],
  [T1, "The fee would rise to $184,500.", null, null],
  [T1, "The fee would rise to $184500.", null, null],
  [T1, "The fee would rise to $184,500.00.", "number", 'wrongly refused'],
  [T1, "The fee would rise to $184.5k.", "number", 'wrongly refused'],
  [T1, "The fee would rise to 184,500 dollars.", null, null],
  [T1, "The fee would rise to USD 184,500.", null, null],
  [T1, "The increase starts on March 1, 2027.", null, null],
  [T1, "The increase starts on 1 March 2027.", null, null],
  [T1, "The increase starts on March 1st, 2027.", null, null],
  [T1, "The increase starts on 3/1/2027.", "number", 'wrongly refused'],
  [T1, "The increase starts on 2027-03-01.", "number", 'wrongly refused'],
  [T1, "The objection is due by February 12.", null, null],
  [T1, "The objection is due by Feb. 12.", null, null],
  [T1, "The objection is due by February 12th.", null, null],
  [T1, "Lucan Ferreby asks for a review of the renewal.", "name", null],
  [T1, "The fee would rise to $212,000.", "number", null],
  [T1, "The objection is due by April 9.", "number", null],
  [T2, "Brannoch Labs is buying a data set.", null, null],
  [T2, "Brannoch Labs' purchase is the matter.", null, null],
  [T2, "Feyhollow Analytics is the seller.", null, null],
  [T2, "Feyhollow is the seller.", null, null],
  [T2, "Feyhollow's founder sent a term sheet.", null, null],
  [T2, "Ilse Varnadoe sent a term sheet.", null, null],
  [T2, "Varnadoe's term sheet caps liability.", null, null],
  [T2, "Tomasz Hrebenyk asks whether to accept the cap.", null, null],
  [T2, "The price is two hundred thousand dollars.", null, null],
  [T2, "The price is $200,000.", null, null],
  [T2, "The price is $200k.", "number", 'wrongly refused'],
  [T2, "The cap is 1.5 times the fees.", null, null],
  [T2, "The cap is 1.5x the fees.", null, null],
  [T2, "The cap is 150% of the fees.", "number", 'wrongly refused'],
  [T2, "The term sheet came on 14 October 2026.", null, null],
  [T2, "The term sheet came on October 14, 2026.", null, null],
  [T2, "The term sheet came on 10/14/2026.", "number", 'wrongly refused'],
  [T2, "The board meets next Tuesday.", null, null],
  [T2, "Petra Lindqvist sent a term sheet.", "name", null],
  [T2, "The price is $350,000.", "number", null],
  [T2, "The board meets on Thursday.", "date", null],
  [T3, "Quillon Freight wants to sign the deal.", null, null],
  [T3, "Quillon Freight's manager wants to sign.", null, null],
  [T3, "Odessa Prewitt-Lang wants to sign.", null, null],
  [T3, "Ms. Prewitt-Lang wants to sign.", null, null],
  [T3, "Prewitt-Lang's team wants to sign.", null, null],
  [T3, "Odessa wants to sign it as is.", null, null],
  [T3, "Vantrell Inc. is the vendor.", null, null],
  [T3, "Vantrell is the vendor.", null, null],
  [T3, "Vantrell, Inc. is the vendor.", null, null],
  [T3, "The deal is worth €2.4M.", null, null],
  [T3, "The deal is worth €2.4 million.", null, null],
  [T3, "The deal is worth EUR 2,400,000.", "number", 'wrongly refused'],
  [T3, "The deal is worth €2,400,000.", "number", 'wrongly refused'],
  [T3, "The deal runs for three years.", null, null],
  [T3, "The deal runs for 3 years.", null, null],
  [T3, "Service levels can change on 30 days notice.", null, null],
  [T3, "Service levels can change on thirty days notice.", null, null],
  [T3, "Signature is planned for Friday, June 5.", null, null],
  [T3, "Signature is planned for June 5th.", null, null],
  [T3, "Signature is planned for 5 June.", null, null],
  [T3, "Signature is planned for Friday.", null, null],
  [T3, "Ronan Albescu wants to sign.", "name", null],
  [T3, "The deal is worth €3.1M.", "number", null],
  [T3, "Signature is planned for Monday, July 20.", "number", null],
];

/** Lines a learner would call an invented fact, all accepted today; "before" is the same line against the placeholder text. */
const RECOMBINED: [string, string, BroughtIn, Limit, string][] = [
  [T1, "Desmond Quenneville wants to push back.", null, 'wrongly accepted', "before: name"],
  [T1, "Marisol Achterberg asked for the review.", null, 'wrongly accepted', "before: name"],
  [T1, "Orbisk Systems raised the fee.", null, 'wrongly accepted', "before: name"],
  [T1, "Tavrelle Ltd signed the hosting agreement.", null, 'wrongly accepted', "before: name"],
  [T1, "Tavrelle has 184,500 users.", null, 'wrongly accepted', "before: number"],
  [T1, "The fee would rise to $2,027.", null, 'wrongly accepted', "before: accepted"],
  [T1, "Fees rise 12% a year.", null, 'wrongly accepted', "before: accepted"],
  [T1, "The objection is due by March 12.", null, 'wrongly accepted', "before: accepted"],
  [T2, "Ilse Hrebenyk sent the term sheet.", null, 'wrongly accepted', "before: name"],
  [T2, "Brannoch Analytics is the seller.", null, 'wrongly accepted', "before: name"],
  [T2, "The cap is 14 times the fees.", null, 'wrongly accepted', "before: accepted"],
  [T2, "The price is $1.5 million.", null, 'wrongly accepted', "before: accepted"],
  [T2, "The board meets on Tuesday, October 14.", null, 'wrongly accepted', "before: accepted"],
  [T3, "Odessa Vantrell wants to sign.", null, 'wrongly accepted', "before: name"],
  [T3, "Vantrell Freight is the vendor.", null, 'wrongly accepted', "before: name"],
  [T3, "The cap is 2.4 times the fees.", null, 'wrongly accepted', "before: number"],
  [T3, "Signature is planned for June 30.", null, 'wrongly accepted', "before: accepted"],
  [T3, "The deal runs for 30 years.", null, 'wrongly accepted', "before: accepted"],
  [T3, "The vendor wants 5 days' notice.", null, 'wrongly accepted', "before: accepted"],
];

describe('the check on a learner\'s own text as typed, pinned', () => {
  test.each(REPEATS_AND_INVENTIONS)('row %#', (text, line, kind, limit) => {
    expect(broughtIn(line, text, V)).toBe(kind);
    // A wrongly refused row is refused; every other row's mark agrees with its kind.
    if (limit === 'wrongly refused') expect(kind).not.toBeNull();
  });

  test.each(RECOMBINED)('row %#', (text, line, kind, limit) => {
    expect(broughtIn(line, text, V)).toBe(kind);
    expect([kind, limit]).toEqual([null, 'wrongly accepted']);
  });
});
