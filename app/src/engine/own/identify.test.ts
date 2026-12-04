import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { rawTestContent } from '@/test-content';
import {
  EVERYDAY,
  findIdentifiers,
  isPlaceName,
  OWN_TEXT_MIN,
  placeholdersIn,
  vocabularyOf,
  type Identifier,
  type Vocabulary,
} from './identify';

// The vocabulary the plugin builds, made by the same function: from the frozen test content for the rules, and from the
// bundled set for the properties that quote no card text.
const V = vocabularyOf(vocabularyData(rawTestContent().cards));
const BUNDLED = vocabularyOf(vocabularyData(wholeSetRaw().cards));

const find = (t: string, v: Vocabulary = V) => findIdentifiers(t, v);
const words = (s: string) => s.split(' ');
const rows = (t: string, v: Vocabulary = V) => find(t, v).map((i) => [i.kind, i.text, i.suggested]);
const triples = (t: string) => find(t).map((i) => [i.kind, i.text, i.placeholder]);
/**
 * Test-side only (the app no longer makes such a text): the text with the given findings replaced by their placeholders.
 * It lets the rules below keep stating what each finds, and what label each gets, as a replaced sentence.
 */
const replaced = (raw: string, found: readonly Identifier[]) => {
  let out = '';
  let at = 0;
  for (const i of found) {
    out += raw.slice(at, i.start) + i.placeholder;
    at = i.end;
  }
  return out + raw.slice(at);
};
/** The text with every finding replaced. */
const once = (t: string, v: Vocabulary = V) => replaced(t, find(t, v));
/** The words a short form shares with its full form (`Identifier.group`), or its own words. */
const groupOf = (i: Identifier) => i.group ?? `${i.kind}:${i.text.toLowerCase().replace(/\s+/g, ' ')}`;
/** The text with the findings replaced that start ticked: those the finder only offers (`suggested` false), and their short forms, stay. */
const replacedTicked = (raw: string, found: readonly Identifier[]) => {
  const off = new Set(found.filter((i) => !i.suggested).map(groupOf));
  return replaced(raw, found.filter((i) => !off.has(groupOf(i))));
};
/** Find-then-replace twice equals once, and the second pass finds nothing. */
const stable = (t: string, v: Vocabulary = V) => {
  const out = once(t, v);
  expect(find(out, v)).toEqual([]);
  expect(once(out, v)).toBe(out);
};

const SAMPLE =
  'Our reseller, Brightwell Systems Inc, wants $2.4 million back. Their counsel Priya Raman wrote from priya@brightwell.example on Tuesday.';

describe('the vocabulary', () => {
  test('is every word written in lower case and every all-capital token, sorted, without repeats, and never a sentence', () => {
    const d = vocabularyData([{ a: 'The grant of a License under the NDA.', b: ['A grant, eBay and the SLA', { c: "the customer's GDPR self-serve plan" }], n: 3 }]);
    expect(d.words).toEqual(['a', 'and', 'customer\'s', 'grant', 'of', 'plan', 'self-serve', 'the', 'under']);
    expect(d.acronyms).toEqual(['GDPR', 'NDA', 'SLA']);
    for (const w of [...d.words, ...d.acronyms]) expect(w).not.toMatch(/\s/);
  });
  test('knows a word in any case, and its forms without a final s, es, ed or ing', () => {
    const v = vocabularyOf({ words: ['grant', 'license', 'match', 'sign'], acronyms: ['SLA'] });
    for (const w of ['Grant', 'GRANT', 'grants', 'Granted', 'Granting', 'Licensing', 'Matches', 'Signs']) expect(v.knows(w)).toBe(true);
    // a stem of fewer than three letters is no evidence: "Ming" is not "me", "Reed" is not "re"
    for (const w of ['Priya', 'Ming', 'Reed', 'Ted', 'Bing']) expect(v.knows(w)).toBe(false);
    expect(v.knows('Thursday')).toBe(true);
    expect(v.acronym('SLA')).toBe(true);
    expect(v.acronym('IBM')).toBe(false);
  });
  test('the everyday list is a few hundred single words', () => {
    expect(EVERYDAY.size).toBeGreaterThan(200);
    expect(EVERYDAY.size).toBeLessThan(800);
    for (const w of EVERYDAY) expect(w).toMatch(/^[a-z][a-z'-]*$/);
  });
});

describe('the other kinds', () => {
  test('an email address, an amount, a company and a name are each found with their span', () => {
    expect(triples(SAMPLE)).toEqual([
      ['company', 'Brightwell Systems Inc', 'Company A'],
      ['amount', '$2.4 million', '[amount]'],
      ['name', 'Priya Raman', 'Name A'],
      ['email', 'priya@brightwell.example', '[email]'],
    ]);
  });
  test('amounts: signs, codes, magnitudes and percents are found; ordinary numbers and months are not', () => {
    const t = 'They pay €500, then 1,200 USD, 40k a year, 3 bn in all, a 15% fee, USD 75.50. We have 12 users and 3 months.';
    expect(find(t).map((i) => i.text)).toEqual(['€500', '1,200 USD', '40k', '3 bn', '15%', 'USD 75.50']);
  });
  test.each([
    ['it would be about 300,000 dollars a year', '300,000 dollars'],
    ['they will pay the 90,000 dollar onboarding fee', '90,000 dollar'],
    ['a fee of 250,000 USD in all', '250,000 USD'],
    ['a fee of 5 euros a seat', '5 euros'],
    ['a fee of 1 euro a seat', '1 euro'],
    ['a fine of 20 pounds', '20 pounds'],
    ['a fine of 1 pound', '1 pound'],
    ['a deal of 1.5 million dollars', '1.5 million dollars'],
    ['a deal of 2 Million Dollars', '2 Million Dollars'],
  ])('a number with a currency word or code after it is an amount, ticked (C4): %s', (t, amount) => {
    expect(rows(`${t}.`)).toEqual([['amount', amount, true]]);
  });
  test.each([
    ['our insurer covers us to 2,000,000 per claim', '2,000,000'],
    ['we have 1,000 users', '1,000'],
    ['a cap of 12,500.50 in all', '12,500.50'],
  ])('a bare number of 1,000 or more written with thousands separators is offered unticked (C4): %s', (t, n) => {
    expect(rows(`${t}.`)).toEqual([['amount', n, false]]);
  });
  test.each([
    'In 2026 we signed on 1 June 2026, for the 40-person team.',
    'Uptime under 99.5% in any month.',
    'See Section 12.3 and clause 4, then 14.2.',
    'We have 999 users and 12 seats.',
    'Call +1 (415) 555-0132 today.',
    'The dollar fell; we keep pounds of paper.',
  ])('not changed by C4: %s', (t) => {
    const before = find(t).map((i) => [i.kind, i.text, i.suggested]);
    expect(before.filter(([k, , ticked]) => k === 'amount' && ticked === false)).toEqual([]);
    expect(before.filter(([k, text]) => k === 'amount' && /dollar|pound/i.test(String(text)))).toEqual([]);
  });
  test('a bare large number beside a sign or a code is the amount as before, ticked', () => {
    expect(rows('They pay $1,200,000 and 1,200 USD.')).toEqual([['amount', '$1,200,000', true], ['amount', '1,200 USD', true]]);
  });
  test('companies: a run of capitalized words ending in a suffix, with a leading everyday word left out', () => {
    const t = 'The Harbor Lane Holdings LLC signed with Orrin GmbH and Fenwick plc, and with Dunmore Corp.';
    expect(triples(t).filter(([k]) => k === 'company')).toEqual([
      ['company', 'Harbor Lane Holdings LLC', 'Company A'],
      ['company', 'Orrin GmbH', 'Company B'],
      ['company', 'Fenwick plc', 'Company C'],
      ['company', 'Dunmore Corp', 'Company D'],
    ]);
  });
  test('a company written with a comma before its suffix is one company', () => {
    const t = 'We paid Acme, Inc., and Brightwell Systems, LLC on time.';
    expect(rows(t)).toEqual([
      ['company', 'Acme, Inc', true],
      ['company', 'Brightwell Systems, LLC', true],
    ]);
    expect(once(t)).toBe('We paid Company A., and Company B on time.');
  });
  test('an everyday word before a company suffix is a company, but a function word is not', () => {
    expect(rows('We signed with Software AG last week.')).toEqual([['company', 'Software AG', true]]);
    expect(rows('We signed with The Inc last week.')).toEqual([]);
  });
  test('a lower-case word that is also a suffix in English prose is not a company', () => {
    expect(rows('Spend limited time on it, and Fenwick co said so.').filter(([k]) => k === 'company')).toEqual([]);
  });
  test('a phone number is found whatever its separators; a year, a date, a decimal and an amount are not', () => {
    expect(triples('Call +1 (415) 555-0132 or 415.555.0199 or 4155550123 today.')).toEqual([
      ['phone', '+1 (415) 555-0132', '[phone]'],
      ['phone', '415.555.0199', '[phone]'],
      ['phone', '4155550123', '[phone]'],
    ]);
    const t = 'In 2024 we signed on 2024-11-22 and 11.22.2024, at 3.14159265 percent, for $1,200,000 and 40 000 USD; write to a.b@c.example.';
    expect(find(t).filter((i) => i.kind === 'phone')).toEqual([]);
  });
  test.each(['2019-2023', '12-15-2024', '01 15 2024', '2024 2025', '2024.01.15', '15.01.2024', '1999 2000 2001'])('%s is not a phone', (x) => {
    expect(find(`The term ran from ${x} in the file.`).filter((i) => i.kind === 'phone')).toEqual([]);
  });
  test('a web address, with or without a scheme, is found without its closing punctuation', () => {
    expect(triples('See https://brightwell.example/terms?x=1, or www.orrin.io/a, or fenwick.com. Also acme.ai/docs.')).toEqual([
      ['link', 'https://brightwell.example/terms?x=1', '[link]'],
      ['link', 'www.orrin.io/a', '[link]'],
      ['link', 'fenwick.com', '[link]'],
      ['link', 'acme.ai/docs', '[link]'],
    ]);
  });
  test.each(['acme.co.uk', 'acme.com.au/docs', 'orrin.de', 'orrin.legal', 'ACME.COM', 'Acme.Com', 'ORRIN.CO.UK'])('%s is one link', (x) => {
    expect(find(`See ${x}, then reply.`).filter((i) => i.kind === 'link').map((i) => i.text)).toEqual([x]);
  });
  test('an email, an amount and an ordinary word with a dot are not a link; nor is a sentence end', () => {
    expect(find('Write to priya@brightwell.example about $2.4 million, version 2.0 and notes.txt, e.g. this one.').map((i) => i.kind)).toEqual(['email', 'amount']);
    expect(find('It was fine.In the end we agreed. Pay in full.').filter((i) => i.kind === 'link')).toEqual([]);
  });
  test('a handle is found as a handle, and the part of an email after its @ is not a handle', () => {
    expect(triples('Write to @priya.nair or @dana_ortiz2 today, not dana@acme.example.')).toEqual([
      ['handle', '@priya.nair', '[handle]'],
      ['handle', '@dana_ortiz2', '[handle]'],
      ['email', 'dana@acme.example', '[email]'],
    ]);
  });
  test('text with no capital letter, no text and a long text are handled', () => {
    expect(find('')).toEqual([]);
    expect(find('a customer wants to end the contract early and has not said why')).toEqual([]);
    const long = `${SAMPLE} `.repeat(23);
    expect(long.length).toBeGreaterThan(3000);
    expect(find(long).length).toBeGreaterThan(90);
  });
  test('the minimum is forty characters', () => {
    expect(OWN_TEXT_MIN).toBe(40);
  });
});

// ---- names: each rule, each row alone ----------------------------------------------------------------------------

type Row = [string, string, unknown[]];
const table = (cases: Row[], v: Vocabulary = V) =>
  test.each(cases)('%s', (_n, t, expected) => {
    expect(rows(t, v)).toEqual(expected);
    stable(t, v);
  });

describe('rule a: a word the vocabulary does not know is a name wherever it stands', () => {
  table([
    ['at the start of a sentence', '…cap to $2M. Ricardo from Finance is worried.', [['amount', '$2M', true], ['name', 'Ricardo', true]]],
    ['as the first word of the text', "Tom said they'd sign if we drop the cap.", [['name', 'Tom', true]]],
    ['at the start of a hard-wrapped line', 'We think we should ask\nMarcus before we sign.', [['name', 'Marcus', true]]],
    ['before a colon, on chat lines', 'Priya: ok\nTom: sure\nPriya: great', [['name', 'Priya', true], ['name', 'Tom', true], ['name', 'Priya', true]]],
    ['in a heading', 'Notes on Lindqvist\nWe should wait.', [['name', 'Lindqvist', true]]],
    ['in capitals, two together', 'Please tell JOHN SMITH about it.', [['name', 'JOHN SMITH', true]]],
    // each is a single all-capital word of five letters or fewer, not an acronym the cards use, with no name word beside
    // it: it may be an acronym, so it is offered, unticked
    ['short capitals alone start unticked', 'call IBM and TOM and SAP', [['name', 'IBM', false], ['name', 'TOM', false], ['name', 'SAP', false]]],
    ['a longer capital word starts ticked', 'Please ask BRIGHTWELL about it.', [['name', 'BRIGHTWELL', true]]],
    ['an acronym the field uses is not a name', 'Please sign the NDA and the MSA, and its SLAs, via the API.', []],
    ['ordinary words in capitals are not names', 'THE SOFTWARE IS PROVIDED AS IS', []],
    ['an email header names the three people and nothing else', 'From: Priya Nair\nSent: Monday, March 3, 2025 4:10 PM\nTo: Kiran Lee\nCc: Dana Ortiz\nSubject: Renewal', [
      ['name', 'Priya Nair', true],
      ['name', 'Kiran Lee', true],
      ['name', 'Dana Ortiz', true],
    ]],
    ['memo headings are not names', 'Background\nRecommendation\nNext Steps\n1. Analysis\nWe agree.', []],
    ['a defined term is not a name', 'This Master Services Agreement governs the Order Form.', []],
    ['a greeting is not a name', 'Dear Sir or Madam', []],
    ['nor an old-fashioned one', 'To Whom It May Concern', []],
    ['a placeholder followed by a full stop is no initial, and the next word is still a name', 'We met Name A. Priya will go.', [['name', 'Priya', true]]],
    ['a placeholder hides nothing beside it', 'Name A said Priya Raman agreed to it.', [['name', 'Priya Raman', true]]],
  ]);
  test('no placeholder the tool writes is ever found', () => {
    expect(find('Name A met Company A, then Name B A wrote to [email] and [amount] about [phone], [link] and [handle]. Company AA agreed.')).toEqual([]);
  });
  test('placeholdersIn gives every placeholder the tool writes, in text order, the same on every call', () => {
    const t = 'Name A met Company AB about [email], [amount], [phone], [link] and [handle]. Name Abc and [name] are none.';
    const all = ['Name A', 'Company AB', '[email]', '[amount]', '[phone]', '[link]', '[handle]'];
    expect(placeholdersIn(t)).toEqual(all);
    expect(placeholdersIn(t)).toEqual(all);
    expect(placeholdersIn('Nothing here.')).toEqual([]);
  });
});

describe('rule b: a run is one finding, from its first name word to its last name word', () => {
  table([
    // rule h offers the known word on its own
    ['a known word after the name does not join it', 'Jane Best signed the order.', [['name', 'Jane', true], ['name', 'Best', false]]],
    ['a weekday before a name does not join', 'On Friday Priya will send it', [['name', 'Friday', false], ['name', 'Priya', true]]],
    ['an everyday word before a name does not join', 'Following Priya Nair, the team agreed.', [['name', 'Priya Nair', true]]],
    ['an everyday word before a company does not join', 'In Acme Corp we trust.', [['company', 'Acme Corp', true]]],
    ['a month before a surname is offered on its own', 'Later May Chen will sign.', [['name', 'May', false], ['name', 'Chen', true]]],
    ['an initial joins the names around it', 'We spoke with Priya R. Nair about it.', [['name', 'Priya R. Nair', true]]],
    ['a single letter and its full stop before a name do not join', 'Option B. Priya will go', [['name', 'Priya', true]]],
    ['a run never crosses a line break', 'We asked Priya\nNair about it.', [['name', 'Priya', true], ['name', 'Nair', true]]],
    ['a comma ends a run, and a person with a title is no company', 'Priya Nair, Co-Founder', [['name', 'Priya Nair', true]]],
    ['a possessive is not part of the name', "Dana Ortiz's colleague will call.", [['name', 'Dana Ortiz', true]]],
  ]);
});

describe('rule c: after a title the next capitalized word is a name, even a known one', () => {
  table([
    ['a known word after Mr.', 'We heard Mr. Grant said no.', [['name', 'Grant', true]]],
    ['a known word after Dr', 'Ask Dr Best about it.', [['name', 'Best', true]]],
    ['the title is not in the span', 'Mrs. Okafor and Prof. Lindqvist agreed.', [['name', 'Okafor', true], ['name', 'Lindqvist', true]]],
    ['an everyday word after a title', 'We asked Ms. Target about it.', [['name', 'Target', true]]],
  ]);
});

describe('rule d: a known word in mid-sentence that looks like a name is offered, unticked', () => {
  table([
    ['a known word mid-sentence', 'We met Target at noon.', [['name', 'Target', false]]],
    ['two together are one finding', 'We asked Target Budget about it.', [['name', 'Target Budget', false]]],
    ['the same word first in a sentence is not offered there by itself', 'Target is our word for it.', []],
    ['after a colon it is not mid-sentence', 'Note: Target is fine.', []],
    ['after an opening quotation mark it is not mid-sentence', 'We call it "Target" here.', []],
    // April is everyday, and rule d never offers an everyday word: this is a miss, accepted
    ['an everyday word is never offered', 'ask April about it', []],
    ['a defined term is never offered', 'Under the Agreement the Services and the Software are licensed.', []],
    ['a known word before a name is offered on its own', 'We met Target Priya there.', [['name', 'Target', false], ['name', 'Priya', true]]],
  ]);
  test('with the bundled cards, a hospital whose words the cards use is one unticked finding', () => {
    expect(rows('We met Harbor Regional Hospital staff.', BUNDLED)).toEqual([['name', 'Harbor Regional Hospital', false]]);
    stable('We met Harbor Regional Hospital staff.', BUNDLED);
  });
});

describe('rule e: a line after a closing line is a signature', () => {
  table([
    ['an everyday word as a name', 'Thanks,\nJune', [['name', 'June', true]]],
    ['known words', 'Thanks for this.\nBest regards\nTarget Budget', [['name', 'Target Budget', true]]],
    ['a name and its title, with the title left', 'Sincerely,\nPriya Nair\nGeneral Counsel', [['name', 'Priya Nair', true]]],
    ['a closing alone is nothing', 'Hello,\nWe need an answer.\nKind regards\nBest wishes', []],
    ['one blank line after the closing still counts', 'Thanks,\n\nJune', [['name', 'June', true]]],
    ['two blank lines do not', 'Thanks,\n\n\nJune', []],
  ]);
});

describe('rule f: a short form is the same party', () => {
  const placeholders = (t: string) => find(t).map((i) => [i.kind, i.text, i.placeholder]);
  test('the first word of a company is that company, wherever it stands', () => {
    const t = 'Ask Acme Corp about it. Acme will pay.';
    expect(rows(t)).toEqual([['company', 'Acme Corp', true], ['company', 'Acme', true]]);
    expect(once(t)).toBe('Ask Company A about it. Company A will pay.');
    stable(t);
  });
  test('the first or last word of a name is that person, with its placeholder and tick box', () => {
    const t = 'Tomas Okafor wrote to us. Tomas said no, and Okafor agreed.';
    expect(placeholders(t)).toEqual([
      ['name', 'Tomas Okafor', 'Name A'],
      ['name', 'Tomas', 'Name A'],
      ['name', 'Okafor', 'Name A'],
    ]);
    expect(new Set(find(t).map(groupOf)).size).toBe(1);
    stable(t);
  });
  test('a short form before the full form shares its placeholder', () => {
    expect(placeholders('We asked Tomas about it. Then we met Tomas Okafor.')).toEqual([
      ['name', 'Tomas', 'Name A'],
      ['name', 'Tomas Okafor', 'Name A'],
    ]);
  });
  test('a word shared by two different names is a name of its own, ticked', () => {
    const t = 'Grant Lee and Grant Park met. Grant agreed.';
    expect(find(t).map((i) => [i.text, i.placeholder, i.suggested])).toEqual([
      ['Grant Lee', 'Name A', true],
      ['Grant Park', 'Name B', true],
      ['Grant', 'Name C', true],
    ]);
    stable(t);
  });
  test('an all-capital first word of a company is that company', () => {
    const t = 'ACME Corp agreed to the SOW. Then ACME paid, and Acme Works Inc did not.';
    expect(placeholders(t)).toEqual([
      ['company', 'ACME Corp', 'Company A'],
      ['company', 'ACME', 'Company A'],
      ['company', 'Acme Works Inc', 'Company B'],
    ]);
  });
  test('a known word beside a name is no short form of it: it is offered on its own, unticked, with its own placeholder', () => {
    expect(triples('Jane Best signed. Best of all, it is done.')).toEqual([
      ['name', 'Jane', 'Name A'],
      ['name', 'Best', 'Name B'],
      ['name', 'Best', 'Name B'],
    ]);
    expect(find('Jane Best signed. Best of all, it is done.').map((i) => i.suggested)).toEqual([true, false, false]);
  });
});

describe('rule g: once found, found wherever the same words appear', () => {
  test('the same name gets the same placeholder every time it appears', () => {
    const t = 'We spoke with Priya Raman. Later we heard from Dana Ortiz, and then PRIYA RAMAN wrote again, and priya raman too.';
    const f = find(t);
    expect(new Set(f.filter((i) => i.text.toLowerCase() === 'priya raman').map((i) => i.placeholder))).toEqual(new Set(['Name A']));
    expect(f.filter((i) => i.text.toLowerCase() === 'priya raman')).toHaveLength(3);
    expect(f.find((i) => i.text === 'Dana Ortiz')!.placeholder).toBe('Name B');
  });
  test('a lone word only with the same capitals', () => {
    expect(find('We met Delphine today, and the delphine plan.').map((i) => i.text)).toEqual(['Delphine']);
  });
  test('a word offered unticked is offered unticked wherever it stands', () => {
    expect(rows('Target is new. We met Target at noon.')).toEqual([['name', 'Target', false], ['name', 'Target', false]]);
  });
  test('a label the learner already wrote is never given to another party', () => {
    expect(find('Name A asked Company A about it, and Priya Raman of Orrin GmbH agreed with Dana Ortiz.').map((i) => [i.text, i.placeholder])).toEqual([
      ['Priya Raman', 'Name B'],
      ['Orrin GmbH', 'Company B'],
      ['Dana Ortiz', 'Name C'],
    ]);
  });
});

// ---- fix round 5: each rule, each row alone ----------------------------------------------------------------------

describe('a word with a clitic is looked up by its stem', () => {
  table([
    ['at a sentence start and in mid-sentence, no contraction is a name', "I'll call Okafor. Then I'll wait.", [['name', 'Okafor', true]]],
    ['nor any of these, first in their sentences', "Okafor said I'm late, I've asked, I'd go. We're in. We'll see. They're out. He'll go. She'll go. You'll see.", [['name', 'Okafor', true]]],
    ['nor the negatives, before a name or alone', "Can't Okafor? Won't. Didn't. Doesn't. Wasn't. Couldn't. Wouldn't. Shouldn't. It's fine. That's it. Let's go.", [['name', 'Okafor', true]]],
    ['nor any of them in mid-sentence', "We met and I'll go; we're here, they're late, he'll call, she'll sign, you'll see, it's fine, that's it, let's go, can't, won't, didn't, doesn't, wasn't, couldn't, wouldn't, shouldn't.", []],
    ["a possessive is left in the text", "Okafor's team said no.", [['name', 'Okafor', true]]],
    ['a curly possessive too', 'Okafor’s team said no.', [['name', 'Okafor', true]]],
  ]);
  test("the clitic stays outside the placeholder", () => {
    expect(once("Okafor's team and Priya'll agree.")).toBe("Name A's team and Name B'll agree.");
  });
});

describe('dates and clock words are not names', () => {
  table([
    ['a reply header', 'On Mon, Nov 3, 2025 at 4:10 PM Priya Nair <priya@brightwell.example> wrote:', [['name', 'Priya Nair', true], ['email', 'priya@brightwell.example', true]]],
    ['a date line', 'Date: Fri, Oct 31', []],
    ['a sent line', 'Sent: Wed, 5 Nov', []],
    ['clock words, time zones and abbreviations with a full stop', 'Meet at 9 AM EST or 6 AM PST on Tues. or Thurs. in Sept.', []],
  ]);
  test('every weekday and month abbreviation is everyday', () => {
    for (const w of words('mon tue tues wed thu thur thurs fri sat sun jan feb mar apr jun jul aug sep sept oct nov dec')) expect(EVERYDAY.has(w)).toBe(true);
  });
});

describe('in a run written in capitals a finding is only its name words', () => {
  table(
    [
      ['an unknown word of more than five letters, ticked', 'IN NO EVENT SHALL BRIGHTWELL BE LIABLE FOR ANY DAMAGES, EVEN IF ADVISED.', [['name', 'BRIGHTWELL', true]]],
      ['a company with its suffix, ticked', 'IN NO EVENT WILL ACME CORPORATION BE LIABLE FOR ANY INDIRECT DAMAGES.', [['company', 'ACME CORPORATION', true]]],
      ['the party at the start of a clause', 'Section 9. LIMITATION OF LIABILITY. VERIDIAN SHALL NOT BE LIABLE FOR LOSS.', [['name', 'VERIDIAN', true]]],
      ['two parties joined by a known word are two findings', 'IN NO EVENT SHALL ZANTHE OR LINDQVIST BE LIABLE.', [['name', 'ZANTHE', true], ['name', 'LINDQVIST', true]]],
      ['a suffix with no name word before it is no company', 'INCLUDING BUT NOT LIMITED TO LOSS.', []],
      ['nor at the end of the run', 'THE LIABILITY IS NOT LIMITED', []],
      ['two name words together are one finding', 'Please tell JOHN SMITH about it.', [['name', 'JOHN SMITH', true]]],
    ],
    BUNDLED,
  );
  test('the clause is left as it was', () => {
    expect(once('IN NO EVENT SHALL BRIGHTWELL BE LIABLE FOR ANY DAMAGES, EVEN IF ADVISED.', BUNDLED)).toBe('IN NO EVENT SHALL Name A BE LIABLE FOR ANY DAMAGES, EVEN IF ADVISED.');
    expect(once('IN NO EVENT WILL ACME CORPORATION BE LIABLE FOR ANY INDIRECT DAMAGES.', BUNDLED)).toBe('IN NO EVENT WILL Company A BE LIABLE FOR ANY INDIRECT DAMAGES.');
  });
});

describe('rule h: a known word beside a name, or as a speaker label, is offered unticked', () => {
  table(
    [
      ['a known first name before a surname', 'Mark Okafor will call.', [['name', 'Mark', false], ['name', 'Okafor', true]]],
      ['an auxiliary that is a first name', 'Will Okafor called.', [['name', 'Will', false], ['name', 'Okafor', true]]],
      ['an everyday verb that is a first name', 'Hope Lindqvist called.', [['name', 'Hope', false], ['name', 'Lindqvist', true]]],
      ['a known surname after a first name, and again alone: one box', 'Jane Best signed. Best said no.', [['name', 'Jane', true], ['name', 'Best', false], ['name', 'Best', false]]],
      ['speaker labels', 'Mark: ok\nGrace: sure', [['name', 'Mark', false], ['name', 'Grace', false]]],
      ['a header word is no speaker label', 'Subject: Okafor\nDate: Mon\nNote: fine\nMark: ok', [['name', 'Okafor', true], ['name', 'Mark', false]]],
      ['a note verb before a name: Ask', 'Ask Okafor', [['name', 'Okafor', true]]],
      ['Call', 'Call Priya', [['name', 'Priya', true]]],
      ['Draft', "Draft Okafor's memo", [['name', 'Okafor', true]]],
      ['Email', 'Email Okafor today', [['name', 'Okafor', true]]],
      ['Per', 'Per Lindqvist, yes', [['name', 'Lindqvist', true]]],
      ['Re', 'Re Okafor', [['name', 'Okafor', true]]],
      ['Fwd', 'Fwd Okafor', [['name', 'Okafor', true]]],
      ['a greeting before a name', 'Dear Priya', [['name', 'Priya', true]]],
      ['a preposition', "In Okafor's view", [['name', 'Okafor', true]]],
      ['an article', 'The Okafor file', [['name', 'Okafor', true]]],
      ['a defined term', 'Okafor Master Services Agreement', [['name', 'Okafor', true]]],
      ['a month after a digit', 'On 5 May Priya signed.', [['name', 'Priya', true]]],
      ['a month before a digit', 'Priya May 5 signed.', [['name', 'Priya', true]]],
      ['a word after which the run goes on to a defined term', 'The Brightwell Labs Data Processing Addendum applies.', [['name', 'Brightwell Labs', true]]],
      ['words that open a sentence and are no name', 'Determining the cap is hard. Suppose it fails. Ensuring it works matters.', []],
      // fix round 4: in mid-sentence a word known only through an ending is a name, ticked (it was offered unticked)
      ['a surname that is a known word plus an ending is a name in mid-sentence', 'We met Harding at noon.', [['name', 'Harding', true]]],
    ],
    BUNDLED,
  );
  test('the offered word never changes the span of the name beside it', () => {
    const f = find('Mark Okafor will call.', BUNDLED);
    expect(f.map((i) => [i.text, i.placeholder])).toEqual([['Mark', 'Name A'], ['Okafor', 'Name B']]);
    expect(replacedTicked('Mark Okafor will call.', f)).toBe('Mark Name B will call.');
  });
  test('the opening words the reading found are everyday', () => {
    for (const w of words('determine determining suppose supposing ensure ensuring')) expect(EVERYDAY.has(w)).toBe(true);
    for (const w of ['Determining', 'Suppose', 'Ensuring']) expect(BUNDLED.knows(w)).toBe(true);
  });
});

describe('known words no longer join the tail of a name', () => {
  table(
    [
      ['a document type after a company name stays', 'The Brightwell Labs Data Processing Addendum applies.', [['name', 'Brightwell Labs', true]]],
      ['a subject line keeps its words', 'Re: Globex Subscription Renewal', [['name', 'Globex', true]]],
      ['a known word after a first name is offered on its own', 'Jane Best', [['name', 'Jane', true], ['name', 'Best', false]]],
      ['lower-case particles between two name words join', 'Ludwig van der Berg and Maria de la Cruz signed.', [['name', 'Ludwig van der Berg', true], ['name', 'Maria de la Cruz', true]]],
      ['"of" is no particle', 'the Harbor of Lindqvist', [['name', 'Harbor', false], ['name', 'Lindqvist', true]]],
    ],
    BUNDLED,
  );
  test('the document type is kept in the preview', () => {
    expect(once('The Brightwell Labs Data Processing Addendum applies.', BUNDLED)).toBe('The Name A Data Processing Addendum applies.');
    expect(once('Re: Globex Subscription Renewal', BUNDLED)).toBe('Re: Name A Subscription Renewal');
  });
});

describe('the minor rules', () => {
  table([
    ['a no-break space and a narrow one are spaces in a run', 'Priya\u00a0Nair and Jane\u202fBest met.', [['name', 'Priya\u00a0Nair', true], ['name', 'Jane', true], ['name', 'Best', false]]],
    ['a no-break space before a suffix', 'We paid Priya Nair\u00a0Inc today.', [['company', 'Priya Nair\u00a0Inc', true]]],
    ['one blank line between a closing and the name', 'Best,\n\nJune', [['name', 'June', true]]],
    ['a closing and a name on one line', 'Thanks, June', [['name', 'June', true]]],
    ['a closing and two names on one line', 'Best regards, Will Okafor', [['name', 'Will Okafor', true]]],
    ['a closing to a group is no signature', 'Thanks, All', []],
    ['an initial before a surname joins it', 'J. Okafor and R. Nair signed.', [['name', 'J. Okafor', true], ['name', 'R. Nair', true]]],
    ['two initials', 'We asked R. T. Nair.', [['name', 'R. T. Nair', true]]],
    ['a letter after a capitalized word is no initial', 'Option B. Priya will go', [['name', 'Priya', true]]],
    ['nor after Exhibit', 'Exhibit B. Acme signed', [['name', 'Acme', true]]],
    ['a comma suffix that is not the last capitalized word is no company', 'Priya Nair, Limited Partner', [['name', 'Priya Nair', true]]],
    ['a comma suffix that is', 'Acme, Inc. signed.', [['company', 'Acme, Inc', true]]],
    ['job words are everyday', 'Our paralegal Treasurer Analyst Intern Secretary Supervisor Co-Chair met.', []],
    ['signature-block words are everyday', 'Tel: 1 Fax: 2 Attn: Suite Apt Ext Mobile Office Direct', []],
    ['chat words are everyday', 'Pls. Thx. Awesome. Wonderful. Absolutely. Definitely. Certainly. Apparently. Totally. Indeed. Pretty. Howdy. Hiya. Kindly. Approximately. Hey. Yep. Nope. Okay. Ok.', []],
  ]);
  test('a short form shared by a company and a name found in the same text is the company', () => {
    const t = 'Globex Corporation (Globex) and Globex Subscription Renewal.';
    expect(triples(t)).toEqual([
      ['company', 'Globex Corporation', 'Company A'],
      ['company', 'Globex', 'Company A'],
      // the frozen cards do not know "subscription": here it is a name of its own, and "Globex" is not its short form
      ['name', 'Globex Subscription', 'Name A'],
    ]);
    expect(triples('Globex Corporation (Globex) wants a Globex Subscription Renewal.').filter(([, w]) => w === 'Globex')).toEqual([['company', 'Globex', 'Company A']]);
    stable(t);
  });
  test('the two words added only to pass a test are gone', () => {
    expect(EVERYDAY.has('midway')).toBe(false);
    expect(EVERYDAY.has('weave')).toBe(false);
    expect(rows('We met Midway Partners and Weave today.', BUNDLED)).toEqual([['name', 'Midway', true], ['name', 'Weave', true]]);
  });
});

// ---- fix round 4: hyphenated words, places, boilerplate and words known only through an ending -------------------

describe('a hyphenated word with a common prefix is an ordinary word', () => {
  table(
    [
      ['at a sentence start', 'Pre-signing diligence matters.', []],
      ['in mid-sentence', 'We discussed Pre-signing diligence.', []],
      ['each of the reviewed words, at a sentence start', 'Co-counsel agreed. Post-signing steps. Exit-plan matters. Non-compete terms. Sub-processor terms.', []],
      ['each of them in mid-sentence', 'Confirm the Non-compete, the Sub-processor, the Exit-plan, the Post-signing steps and the Co-counsel.', []],
      ['a known word with a lower-case second part is not offered in mid-sentence', 'We need an Exit-plan now.', []],
      ['a product name stays a finding', 'We use OpenAI-style tools.', [['name', 'OpenAI-style', true]]],
      ['a name after a prefix is found, as the whole word', 'The Pre-Okafor review is late.', [['name', 'Pre-Okafor', true]]],
      ['a prefix standing alone is no ordinary word', 'We asked Pre and Sub about it.', [['name', 'Pre', true], ['name', 'Sub', true]]],
      ['nor first in a sentence', 'Pre said no. Sub agreed.', [['name', 'Pre', true], ['name', 'Sub', true]]],
      ['two prefixes alone make no known word', 'We met Pre-Co today.', [['name', 'Pre-Co', true]]],
    ],
    BUNDLED,
  );
});

describe('places and nationalities are offered unticked', () => {
  table(
    [
      ['a two-word place is one finding', 'A New York or Delaware court may hear it.', [['name', 'New York', false], ['name', 'Delaware', false]]],
      ['the reviewed sentence: every place and nationality', 'Dutch law and German courts; governed by the laws of England and Delaware. California and New York. The European Union. Chinese vendor, American buyer, British Virgin Islands.', [
        ['name', 'Dutch', false],
        ['name', 'German', false],
        ['name', 'England', false],
        ['name', 'Delaware', false],
        ['name', 'California', false],
        ['name', 'New York', false],
        ['name', 'European Union', false],
        ['name', 'Chinese', false],
        ['name', 'American', false],
        ['name', 'British Virgin Islands', false],
      ]],
      ['a question about the governing law', 'Which law governs, English or Dutch?', [['name', 'English', false], ['name', 'Dutch', false]]],
      ['the ruling rows', 'English law, German courts, the laws of England and Delaware, New York, British Virgin Islands and the European Union.', [
        ['name', 'English', false],
        ['name', 'German', false],
        ['name', 'England', false],
        ['name', 'Delaware', false],
        ['name', 'New York', false],
        ['name', 'British Virgin Islands', false],
        ['name', 'European Union', false],
      ]],
      ['a place written in capitals', 'GOVERNED BY THE LAW OF THE STATE OF DELAWARE.', [['name', 'DELAWARE', false]]],
      ['a place beside a company suffix is part of the company, ticked', 'Delaware Holdings LLC signed.', [['company', 'Delaware Holdings LLC', true]]],
      ['in capitals too', 'DELAWARE HOLDINGS LLC signed.', [['company', 'DELAWARE HOLDINGS LLC', true]]],
      ['a place directly beside a name word is part of the name, ticked', 'Dawn French wrote. Okafor England signed. England Okafor agreed.', [
        ['name', 'Dawn French', true],
        ['name', 'Okafor England', true],
        ['name', 'England Okafor', true],
      ]],
      ['after a title a place is a name', 'Mr. England agreed.', [['name', 'England', true]]],
      ['the cost, stated: a person named England standing alone is only offered', 'England said no.', [['name', 'England', false]]],
    ],
    BUNDLED,
  );
  // Places that are common given names or surnames are not on the list: they behave as any unknown word, ticked.
  table(
    [
      ['Georgia Okafor', 'Georgia Okafor signed.', [['name', 'Georgia Okafor', true]]],
      ['Jordan alone', 'Jordan said no.', [['name', 'Jordan', true]]],
      ['Jordan Lee', 'We met Jordan Lee.', [['name', 'Jordan Lee', true]]],
      ['Denzel Washington', 'Denzel Washington called.', [['name', 'Denzel Washington', true]]],
      ['Virginia Ross', 'Virginia Ross agreed.', [['name', 'Virginia Ross', true]]],
      ['India Patel', 'India Patel signed.', [['name', 'India Patel', true]]],
      ['Israel Adams', 'Israel Adams called.', [['name', 'Israel Adams', true]]],
      ['Chad alone', 'Chad wants out.', [['name', 'Chad', true]]],
      ['Mr. Jordan', 'Mr. Jordan agreed.', [['name', 'Jordan', true]]],
      ['the cost, stated: Georgia law and Washington courts are replaced by default', 'Georgia law applies. Washington courts sit.', [['name', 'Georgia', true], ['name', 'Washington', true]]],
    ],
    BUNDLED,
  );
  // fix round 5: a place joined to a lower-case tail of known words is that place, offered unticked as one finding
  table(
    [
      ['a place and its tail', 'The Delaware-based buyer may object.', [['name', 'Delaware-based', false]]],
      ['a two-word place and its tail are one finding', 'A New York-based vendor signs.', [['name', 'New York-based', false]]],
      ['a nationality and its tail', 'Could a Chinese-owned affiliate be a Competitor?', [['name', 'Chinese-owned', false], ['name', 'Competitor', false]]],
      ['a tail of several known parts', 'The English-law-governed deal and the Delaware-style clause.', [['name', 'English-law-governed', false], ['name', 'Delaware-style', false]]],
      ['a tail with a capital is judged as before', 'The Delaware-Okafor deal closed.', [['name', 'Delaware-Okafor', true]]],
      ['a tail of known words with a capital is judged as before', 'The Delaware-Holdings deal closed.', [['name', 'Delaware-Holdings', true]]],
      ['a tail with an unknown part is judged as before', 'The Delaware-zorbish deal closed.', [['name', 'Delaware-zorbish', true]]],
      ['a common-name place with a tail that marks a place', 'The Georgia-based buyer, the Jordan-registered fund and the Washington-headquartered bank.', [['name', 'Georgia-based', false], ['name', 'Jordan-registered', false], ['name', 'Washington-headquartered', false]]],
      ['a common-name place with any other tail is judged as before', 'The Jordan-led team met Georgia-Okafor.', [['name', 'Jordan-led', true], ['name', 'Georgia-Okafor', true]]],
      // T23-k: "owned" is no place tail, so a common-name place before it is replaced by default, as a name would be.
      ['a common-name place before "owned" is replaced by default (T23-k)', 'The Jackson-owned firm and the Chelsea-owned shop.', [['name', 'Jackson-owned', true], ['name', 'Chelsea-owned', true]]],
      ['a common-name place before "based" is still offered (T23-k)', 'The Lincoln-based buyer may object.', [['name', 'Lincoln-based', false]]],
      ['Cayman alone is a place', 'We set up the Cayman entity.', [['name', 'Cayman', false]]],
      ['the Cayman Islands are one place', 'It sits in the Cayman Islands.', [['name', 'Cayman Islands', false]]],
    ],
    BUNDLED,
  );
  test('a place is offered unticked wherever it appears, with one box', () => {
    const f = find('Delaware law applies. The Delaware court sits.', BUNDLED);
    expect(f.map((i) => [i.text, i.suggested, i.placeholder])).toEqual([['Delaware', false, 'Name A'], ['Delaware', false, 'Name A']]);
    expect(once('Delaware law applies.', BUNDLED)).toBe('Name A law applies.');
  });
});

describe('contract boilerplate is ordinary', () => {
  table(
    [
      ['a limitation of liability in capitals', 'IN NO EVENT SHALL EITHER PARTY BE LIABLE FOR ANY CONSEQUENTIAL OR INCIDENTAL DAMAGES.', []],
      ['a warranty disclaimer in capitals', 'THE SOFTWARE IS SUPPLIED AS IS, WITH NO WARRANTY OF ANY KIND, INCLUDING OF MERCHANTABILITY, OF FITNESS FOR A PARTICULAR PURPOSE AND OF NONINFRINGEMENT.', []],
      ['the drafting words', 'NOTWITHSTANDING THE FOREGOING, HEREUNDER, THEREOF, THERETO, AFORESAID, HEREINAFTER, WITNESSETH; WILFUL MISCONDUCT; THE INDEMNIFIED PARTY.', []],
    ],
    BUNDLED,
  );
  test('the words added are everyday', () => {
    for (const w of words('incidental noninfringement howsoever whatsoever notwithstanding foregoing hereof hereto hereunder thereof therein thereto thereunder aforesaid hereinafter witnesseth wilful indemnified esq')) {
      expect(EVERYDAY.has(w)).toBe(true);
    }
  });
});

describe('in mid-sentence, a capitalized word known only through an ending is a name', () => {
  table(
    [
      ['a surname plus a known word after it', 'We must ensure Harding Systems signs.', [['name', 'Harding', true], ['name', 'Systems', false]]],
      ['three such surnames', 'We met Wells, Fielding and Shields today.', [['name', 'Wells', true], ['name', 'Fielding', true], ['name', 'Shields', true]]],
      // a stated miss: at the start of a sentence it is left as it was
      ['first in a sentence it is not found', 'Harding agreed.', []],
      ['a card word with an ending is not reached: a stated miss', 'Banks agreed.', []],
      ['card forms known only through an ending are everyday', 'We asked the United team, the Functioning Commons and the Enterprises unit; the Indemnifying Party agreed.', []],
    ],
    BUNDLED,
  );
  test('the vocabulary tells a word it holds from one it knows only through an ending', () => {
    const v = vocabularyOf({ words: ['hard', 'grant', 'wells'], acronyms: [] });
    expect(v.knows('Harding')).toBe(true);
    expect(v.exactly('Harding')).toBe(false);
    expect(v.exactly('Hard')).toBe(true);
    expect(v.exactly('Wells')).toBe(true);
    expect(v.exactly('Thursday')).toBe(true);
    expect(v.exactly('Grants')).toBe(false);
  });
});

describe('the names the reviews named are still ticked', () => {
  table(
    [
      ['each of them', 'We told Okafor, Northwind, Initech Solutions LLC, Delaware Holdings LLC, Ms. Ortiz and Ann.', [
        ['name', 'Okafor', true],
        ['name', 'Northwind', true],
        ['company', 'Initech Solutions LLC', true],
        ['company', 'Delaware Holdings LLC', true],
        ['name', 'Ortiz', true],
        ['name', 'Ann', true],
      ]],
    ],
    BUNDLED,
  );
});

// ---- six realistic texts, under the bundled vocabulary --------------------------------------------------------------

const FWD = [
  'From: Teodoro Valcourt <tvalcourt@quillmere-labs.example>',
  'Sent: Wed, Nov 5, 2025 9:41 AM',
  'To: Renske Halloran',
  'Cc: Mark Ostrowski; Odile Penhallow',
  'Subject: FW: Renewal of the Corvanta Analytics MSA',
  '',
  'Renske,',
  '',
  "Forwarding the thread from Corvanta. Their counsel, Ilse Brandvold, says the cap has to go up to $2.4M or they walk. Mark thinks we can live with it, but Odile is worried about the data terms. I'll be in Tacoma till Friday, so can you take the call with Corvanta on Thu?",
  '',
  'On Mon, Nov 3, 2025 at 4:10 PM Ilse Brandvold <ilse@corvanta.example> wrote:',
  "> We're firm on the cap. Let's talk this week.",
  '',
  'Thanks,',
  'Teodoro',
  '',
  'Teodoro Valcourt',
  'Senior Director, Partnerships',
  'Quillmere Labs, Inc.',
  'Tel: +1 415 555 0142',
  'www.quillmere-labs.example',
  '',
  'CONFIDENTIAL: This message may contain privileged information.',
].join('\n');
const WRAPPED = [
  'Hi Joaquim,',
  '',
  'I spoke with Annegret Vollmar yesterday and she confirmed that',
  "Will Brannagh is on board with the revised indemnity, as long as",
  'Feldspar Holdings can live with the liability cap. Ottilie said',
  "she'd send the redline by Monday. In the meantime Okwuosa and",
  "his team are reviewing the SLA schedule. Don't wait on me if",
  'Delphine needs anything.',
  '',
  'Best regards,',
  'Wendell Pruett',
].join('\n');
const CHAT = [
  'Priyanka: did Halvorsen Inc agree to the new cap?',
  "Mark: not yet. Teodoro says legal needs one more day",
  'Priyanka: ok. Tell Lindqvist we are fine with 12 months',
  "Grace: Will do. I'll set up a call at 3pm EST",
  'Mark: thx',
].join('\n');
const MEMOX = [
  'PRIVILEGED AND CONFIDENTIAL',
  'MEMORANDUM',
  '',
  'To: Dorotea Fenwright',
  'From: Kasimir Oduya',
  'Re: Globane Subscription Renewal',
  '',
  'Background',
  'Globane Corporation ("Globane") wants to renew the Master Services Agreement (the "Agreement") with a 40% increase. Capitalized terms not defined here have the meanings in the Agreement.',
  '',
  'Recommendation',
  'Push back on the uplift. Under Section 4.2, Globane may only raise fees once per Term. Next Steps: Kasimir to call J. Lindqvist.',
  '',
  '1. Analysis',
  "The Customer has leverage because Globane Corporation's Chief Technology Officer, Samira Hadley-Orne, has said the platform is strategic.",
].join('\n');
const LETTER = [
  'Re: Termination of the Services Agreement dated March 3, 2024',
  '',
  'Dear Sir or Madam,',
  '',
  'We write on behalf of our client, Corvanta Analytics Ltd, about your notice of termination. Our client disputes the notice. Please contact Mr. Haldane or Ms. Okafor at your earliest convenience, or write to Priyanka Rao, Limited Partner.',
  '',
  'Yours faithfully,',
  '',
  'Imogen Fairweather',
  'Partner',
].join('\n');
const CAPS = [
  'THE SOFTWARE IS SUPPLIED AS IS, WITH NO WARRANTY OF ANY KIND. IN NO EVENT SHALL QUILLMERE LABS OR LINDQVIST BE LIABLE FOR ANY DAMAGES.',
  '',
  'IN NO EVENT WILL HALVORSEN CORPORATION BE LIABLE FOR ANY INDIRECT DAMAGES, INCLUDING BUT NOT LIMITED TO LOST PROFITS.',
  '',
  'THIS AGREEMENT IS BETWEEN ZANTHE SYSTEMS AND CORVANTA. SIGNED BY: MARCUS OKWUOSA',
].join('\n');

const exactB = (t: string) => find(t, BUNDLED).map((i) => [i.kind, i.text, i.placeholder, i.suggested]);
/** Each text, its invented names, and the ones the check only offers unticked (left in the text unless ticked). */
const SIX: [string, string, string[], string[]][] = [
  ['a forwarded email with a header block', FWD, ['Teodoro', 'Valcourt', 'tvalcourt', 'quillmere', 'Quillmere', 'Renske', 'Halloran', 'Ostrowski', 'Odile', 'Penhallow', 'Corvanta', 'corvanta', 'Ilse', 'Brandvold', 'Tacoma', '0142'], ['Mark']],
  ['a hard-wrapped email', WRAPPED, ['Joaquim', 'Annegret', 'Vollmar', 'Brannagh', 'Feldspar', 'Ottilie', 'Okwuosa', 'Delphine', 'Wendell', 'Pruett'], ['Will']],
  ['a chat with speaker labels', CHAT, ['Priyanka', 'Halvorsen', 'Teodoro', 'Lindqvist'], ['Mark', 'Grace']],
  ['a memo with headings', MEMOX, ['Dorotea', 'Fenwright', 'Kasimir', 'Oduya', 'Globane', 'Lindqvist', 'Samira', 'Hadley'], []],
  ['a formal letter', LETTER, ['Corvanta', 'Haldane', 'Okafor', 'Priyanka', 'Rao', 'Imogen', 'Fairweather'], []],
  ['a text with all-capital clauses', CAPS, ['QUILLMERE', 'LINDQVIST', 'HALVORSEN', 'ZANTHE', 'CORVANTA', 'MARCUS', 'OKWUOSA'], []],
];

describe('six realistic pasted texts, with the bundled cards', () => {
  test('the forwarded email: every finding', () => {
    expect(exactB(FWD)).toEqual([
      ['name', 'Teodoro Valcourt', 'Name A', true],
      ['email', 'tvalcourt@quillmere-labs.example', '[email]', true],
      ['name', 'Renske Halloran', 'Name B', true],
      ['name', 'Mark', 'Name C', false],
      ['name', 'Ostrowski', 'Name D', true],
      ['name', 'Odile Penhallow', 'Name E', true],
      ['name', 'Corvanta', 'Name F', true],
      ['name', 'Analytics', 'Name G', false],
      ['name', 'Renske', 'Name B', true],
      ['name', 'Corvanta', 'Name F', true],
      ['name', 'Ilse Brandvold', 'Name H', true],
      ['amount', '$2.4M', '[amount]', true],
      ['name', 'Mark', 'Name C', false],
      ['name', 'Odile', 'Name E', true],
      ['name', 'Tacoma', 'Name I', true],
      ['name', 'Corvanta', 'Name F', true],
      ['name', 'Ilse Brandvold', 'Name H', true],
      ['email', 'ilse@corvanta.example', '[email]', true],
      ['name', 'Teodoro', 'Name A', true],
      ['name', 'Teodoro Valcourt', 'Name A', true],
      ['name', 'Partnerships', 'Name J', false],
      ['company', 'Quillmere Labs, Inc', 'Company A', true],
      ['phone', '+1 415 555 0142', '[phone]', true],
      ['link', 'www.quillmere-labs.example', '[link]', true],
    ]);
  });
  test('the hard-wrapped email: every finding', () => {
    expect(exactB(WRAPPED)).toEqual([
      ['name', 'Joaquim', 'Name A', true],
      ['name', 'Annegret Vollmar', 'Name B', true],
      ['name', 'Will', 'Name C', false],
      ['name', 'Brannagh', 'Name D', true],
      // fix round 4: "Holdings" is known only as "holding" plus an ending, so in mid-sentence it is a name word (rule i)
      ['name', 'Feldspar Holdings', 'Name E', true],
      ['name', 'Ottilie', 'Name F', true],
      ['name', 'Okwuosa', 'Name G', true],
      ['name', 'Delphine', 'Name H', true],
      ['name', 'Wendell Pruett', 'Name I', true],
    ]);
  });
  test('the chat: every finding', () => {
    expect(exactB(CHAT)).toEqual([
      ['name', 'Priyanka', 'Name A', true],
      ['company', 'Halvorsen Inc', 'Company A', true],
      ['name', 'Mark', 'Name B', false],
      ['name', 'Teodoro', 'Name C', true],
      ['name', 'Priyanka', 'Name A', true],
      ['name', 'Lindqvist', 'Name D', true],
      ['name', 'Grace', 'Name E', false],
      ['name', 'Mark', 'Name B', false],
    ]);
  });
  test('the memo: every finding', () => {
    expect(exactB(MEMOX)).toEqual([
      ['name', 'Dorotea Fenwright', 'Name A', true],
      ['name', 'Kasimir Oduya', 'Name B', true],
      ['company', 'Globane', 'Company A', true],
      ['company', 'Globane Corporation', 'Company A', true],
      ['company', 'Globane', 'Company A', true],
      ['amount', '40%', '[amount]', true],
      ['company', 'Globane', 'Company A', true],
      ['name', 'Kasimir', 'Name B', true],
      ['name', 'J. Lindqvist', 'Name C', true],
      ['company', 'Globane Corporation', 'Company A', true],
      ['name', 'Technology', 'Name D', false],
      ['name', 'Samira Hadley-Orne', 'Name E', true],
    ]);
  });
  test('the letter: every finding', () => {
    expect(exactB(LETTER)).toEqual([
      ['company', 'Corvanta Analytics Ltd', 'Company A', true],
      ['name', 'Haldane', 'Name A', true],
      ['name', 'Okafor', 'Name B', true],
      ['name', 'Priyanka Rao', 'Name C', true],
      ['name', 'Imogen Fairweather', 'Name D', true],
    ]);
  });
  test('the capital clauses: every finding', () => {
    expect(exactB(CAPS)).toEqual([
      ['name', 'QUILLMERE LABS', 'Name A', true],
      ['name', 'LINDQVIST', 'Name B', true],
      ['company', 'HALVORSEN CORPORATION', 'Company A', true],
      ['name', 'ZANTHE', 'Name C', true],
      ['name', 'CORVANTA', 'Name D', true],
      ['name', 'MARCUS OKWUOSA', 'Name E', true],
    ]);
  });
  test.each(SIX)('%s: after replacing the ticked ones no invented name is left but the ones offered unticked', (_n, t, invented, offered) => {
    const out = replacedTicked(t, find(t, BUNDLED));
    for (const gone of invented) expect(out).not.toContain(gone);
    // the cost, made visible: these stay in what is sent unless the learner ticks them
    for (const left of offered) {
      expect(out).toMatch(new RegExp(`\\b${left}\\b`));
      expect(find(t, BUNDLED).filter((i) => i.text === left).every((i) => !i.suggested)).toBe(true);
    }
    stable(t, BUNDLED);
  });
});

// ---- realistic texts ----------------------------------------------------------------------------------------------

const EMAIL = [
  'Hi Dana,',
  '',
  'Thanks for sending the draft. Mr. Chen of ACME Corp read it on Monday, and he',
  'wants Priya R. Nair to look at the fees before May 5. ACME wants $48,000 a year.',
  'Please do not send it to Software AG yet.',
  '',
  'May Okafor at Brightwell Systems, LLC said the same. Call her on +1 (415) 555-0132',
  'or see https://brightwell.example/terms before Friday. Brightwell wants the NDA as is.',
  '',
  'Thanks,',
  'Priya Nair',
  'General Counsel',
  'Acme, Inc.',
].join('\n');

const FORWARD = [
  '---------- Forwarded message ---------',
  'From: Marisol Quintero <marisol@vantoria.example>',
  'Sent: Tuesday, April 8, 2025 9:12 AM',
  'To: Desmond Achterberg',
  'Subject: RE: Order Form renewal',
  '',
  'Desmond,',
  '',
  'Vantoria Labs LLC wants to move the renewal to $180,000 a year. Ingrid from Procurement says the cap stays at twelve months of fees. Can you call Ingrid before Thursday? Her number is 415-555-0188.',
  '',
  'Thanks,',
  'Marisol Quintero',
  'Head of Legal Operations',
  'Vantoria Labs',
].join('\n');

const MEMO = [
  'Privileged and Confidential',
  'Memorandum',
  '',
  'To: Okonkwo Banjoko, General Counsel',
  'From: Thessaly Grau',
  'Re: Data Processing Agreement with Brindlecrest',
  '',
  'Background',
  'Brindlecrest Analytics Inc ("Vendor") will process customer records for the Company under the Master Services Agreement dated March 3, 2024 (the "Agreement"). Capitalized terms not defined here have the meanings given in the Agreement.',
  '',
  'Recommendation',
  "We should accept the Vendor's form, subject to the audit right Okonkwo raised.",
  '',
  'Next Steps',
  '1. Thessaly to send comments to Brindlecrest by Friday.',
  '2. Legal to confirm the transfer terms with Yusuf Petrakis.',
].join('\n');

const exact = (t: string) => find(t).map((i) => [i.kind, i.text, i.placeholder, i.suggested]);

describe('realistic pasted texts', () => {
  test('the email: every finding, its kind, placeholder and whether it starts ticked', () => {
    expect(exact(EMAIL)).toEqual([
      ['name', 'Dana', 'Name A', true],
      ['name', 'Chen', 'Name B', true],
      ['company', 'ACME Corp', 'Company A', true],
      ['name', 'Priya R. Nair', 'Name C', true],
      ['company', 'ACME', 'Company A', true],
      ['amount', '$48,000', '[amount]', true],
      ['company', 'Software AG', 'Company B', true],
      // "May" is an everyday word beside a surname: offered on its own, unticked (rule h), and not in "May 5"
      ['name', 'May', 'Name D', false],
      ['name', 'Okafor', 'Name E', true],
      ['company', 'Brightwell Systems, LLC', 'Company C', true],
      ['phone', '+1 (415) 555-0132', '[phone]', true],
      ['link', 'https://brightwell.example/terms', '[link]', true],
      ['company', 'Brightwell', 'Company C', true],
      ['name', 'Priya Nair', 'Name F', true],
      ['company', 'Acme, Inc', 'Company D', true],
    ]);
    expect(once(EMAIL)).toContain('before May 5.');
  });
  test('the forwarded email with a header block and a signature', () => {
    expect(exact(FORWARD)).toEqual([
      ['name', 'Marisol Quintero', 'Name A', true],
      ['email', 'marisol@vantoria.example', '[email]', true],
      ['name', 'Desmond Achterberg', 'Name B', true],
      ['name', 'Desmond', 'Name B', true],
      ['company', 'Vantoria Labs LLC', 'Company A', true],
      ['amount', '$180,000', '[amount]', true],
      ['name', 'Ingrid', 'Name C', true],
      ['name', 'Ingrid', 'Name C', true],
      ['phone', '415-555-0188', '[phone]', true],
      ['name', 'Marisol Quintero', 'Name A', true],
      // the company's name without its suffix is found as a name of its own (a different label, the same words gone)
      ['name', 'Vantoria Labs', 'Name D', true],
    ]);
  });
  test('the memo with headings and a defined-terms sentence', () => {
    expect(exact(MEMO)).toEqual([
      ['name', 'Okonkwo Banjoko', 'Name A', true],
      ['name', 'Thessaly Grau', 'Name B', true],
      // the frozen cards do not know "processing", so it is a name here, and "Agreement" after it no longer joins (nor is
      // "Data" before it offered: the run goes on to a defined term); the bundled cards know it, and there it is offered unticked
      ['name', 'Processing', 'Name C', true],
      ['company', 'Brindlecrest', 'Company A', true],
      ['company', 'Brindlecrest Analytics Inc', 'Company A', true],
      ['name', 'Okonkwo', 'Name A', true],
      ['name', 'Thessaly', 'Name B', true],
      ['company', 'Brindlecrest', 'Company A', true],
      ['name', 'Yusuf Petrakis', 'Name D', true],
    ]);
  });
  const INVENTED = ['Dana', 'Chen', 'ACME', 'Acme', 'Priya', 'Nair', 'Okafor', 'Brightwell', '555-0132', '48,000', 'Marisol', 'Quintero', 'vantoria', 'Vantoria', 'Desmond', 'Achterberg', 'Ingrid', '555-0188', 'Okonkwo', 'Banjoko', 'Thessaly', 'Grau', 'Brindlecrest', 'Yusuf', 'Petrakis'];
  test.each([['the email', EMAIL], ['the forward', FORWARD], ['the memo', MEMO]])('%s: after replacing the ticked ones no invented name is left, with the frozen and the bundled cards', (_n, t) => {
    for (const v of [V, BUNDLED]) {
      const out = replacedTicked(t, find(t, v));
      for (const gone of INVENTED) expect(out).not.toContain(gone);
    }
    expect(once(EMAIL)).toContain('General Counsel');
    expect(once(MEMO)).toContain('Next Steps');
  });
});

// ---- properties ---------------------------------------------------------------------------------------------------

const ALL_TEXTS = [
  SAMPLE,
  EMAIL,
  FORWARD,
  MEMO,
  'Priya Raman of Brightwell Systems Inc wrote from priya@brightwell.example about $2.4 million, see https://brightwell.example/terms or call +1 (415) 555-0132. Dana Ortiz at Orrin GmbH said Lee Park agreed, and Fenwick plc did not. Ping @lee.park. Priya Raman will follow up with Dana.',
  'Tomas said no. Brightwell Systems Inc is late. Tomas Okafor wrote to us. We told Brightwell, and asked Tomas and Okafor. We met Priya Raman and Priya Nair, and asked Priya. ACME Corp agreed, and ACME paid.',
  'From: Priya Nair\nSent: Monday, March 3, 2025 4:10 PM\nTo: Kiran Lee\nCc: Dana Ortiz\nSubject: Renewal',
  'Grant Lee and Grant Park met. Grant agreed. We met Target Budget and Target. Mr. Best and Dr Target came.',
  'Option B. Priya will go. Name A. Target said so. On Friday Priya will send it.',
  'Thanks,\nJune\n\nThanks,\nTarget Budget',
  FWD,
  WRAPPED,
  CHAT,
  MEMOX,
  LETTER,
  CAPS,
  "I'll be in Tacoma till Friday. Mark Okafor, Jane\u00a0Best and J. Nair met Will Okafor. Mark: ok\nThanks, June",
];

describe('properties, on every text above', () => {
  test.each(ALL_TEXTS.map((t) => [t.slice(0, 40), t]))('%s…', (_n, t) => {
    for (const v of [V, BUNDLED]) {
      const f = find(t, v);
      stable(t, v);
      let last = 0;
      const label = new Map<string, string>();
      for (const i of f) {
        expect(t.slice(i.start, i.end)).toBe(i.text);
        expect(i.start).toBeGreaterThanOrEqual(last);
        last = i.end;
        // the same words get the same placeholder
        const k = `${i.kind}:${i.text}`;
        if (label.has(k)) expect(i.placeholder).toBe(label.get(k));
        label.set(k, i.placeholder);
      }
    }
  });
});

describe('the bundled cards', () => {
  test("the finder finds no name or company in any card's own one-line summary and when-to-use lines", () => {
    let lines = 0;
    const hits: string[] = [];
    for (const card of wholeSetRaw().cards as { id: string; one_line?: unknown; when_to_use?: unknown }[]) {
      const own = [card.one_line, ...(Array.isArray(card.when_to_use) ? card.when_to_use : [])].filter((x): x is string => typeof x === 'string');
      lines += own.length;
      for (const line of own) for (const i of find(line, BUNDLED)) if (i.kind === 'name' || i.kind === 'company') hits.push(`${card.id}: ${i.text}`);
    }
    expect(lines).toBeGreaterThan(500);
    // Two words the cards write only at the start of a sentence, so the vocabulary never sees them in lower case: the
    // finder treats them as names, as it would any unknown capitalized word. They are listed here rather than taught to
    // the finder ("Midway" can be a company's name). hierarchical-due-diligence: "Midway through diligence, ...";
    // strategic-acquisition-decision-architecture: "Weave strategic fit, ...".
    const ACCEPTED = ['hierarchical-due-diligence: Midway', 'strategic-acquisition-decision-architecture: Weave'];
    expect(hits.filter((h) => !ACCEPTED.includes(h))).toEqual([]);
    expect(hits).toEqual(ACCEPTED);
  });
});

describe('speed', () => {
  const median = (fn: () => unknown) => {
    fn();
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      const t0 = performance.now();
      fn();
      times.push(performance.now() - t0);
    }
    return times.sort((a, b) => a - b)[4];
  };
  const distinct = Array.from({ length: 600 }, (_, i) => `Xq${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (Math.floor(i / 26) % 26))}v`).join(' ');
  test.each([
    ['distinct unknown capitalized words', distinct],
    ['distinct unknown capitalized words on their own lines', distinct.replace(/ /g, '\n')],
    ['newlines then capitals', '\nAb'.repeat(1000)],
    ['a long run of newlines, then capitals', '\n'.repeat(1400) + 'Ab Cd '.repeat(260)],
    ['one name repeated', 'Priya Raman '.repeat(250)],
    ['many companies', 'Ab Cd Inc. '.repeat(270)],
    ['digits and dots', '1.2.3.4.5 '.repeat(300)],
    ['digits then a letter', '1234567a '.repeat(330)],
    ['many emails', 'a.b@c.example '.repeat(200)],
    ['many phones', '415 555 0134 '.repeat(230)],
    ['many links', 'https://a.example/x '.repeat(150)],
    ['many handles', '@ab.cd '.repeat(400)],
    ['alternating capitals and line breaks', 'A\nB\n'.repeat(750)],
    ['closings and signatures', 'Thanks,\nAb Cd\n'.repeat(250)],
    ['titles and initials', 'Mr. A. B. Cd Dr. E. Fg '.repeat(125)],
    ['known words mid-sentence', 'we met Target Budget '.repeat(150)],
    ['commas and suffixes', 'Acme, Inc, Ab, LLC '.repeat(150)],
    ['placeholders', 'Name A. Company B [email] '.repeat(120)],
  ])('%s at the cap: find runs in under 50 ms', (_n, text) => {
    const t = text.slice(0, 3000);
    expect(median(() => find(t))).toBeLessThan(50);
  });
});

describe('isPlaceName: a whole text that is a place or nationality on the closed lists', () => {
  test('a country, a state, a province, a nationality and a multi-word place; nothing else', () => {
    for (const t of ['Texas', 'California', 'United States', 'United Kingdom', 'European Union', 'New Zealand', 'British Columbia', 'Canadian', 'TEXAS']) expect(isPlaceName(t), t).toBe(true);
    for (const t of ['Brightway', 'Texas Brightway', 'Georgia', 'Jordan', '', 'Slack']) expect(isPlaceName(t), t).toBe(false);
  });
});
