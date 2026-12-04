/**
 * The on-device finder: finds email addresses, amounts, web addresses, phone numbers, handles, companies and names in a
 * text. It is used on what a model writes in an own session (`broughtIn`, read.ts), to refuse a name, number, date or
 * contact the learner's text does not give. The learner's own text is sent as written and is not checked or changed by
 * it. Pure: no network, no model, and nothing kept between calls. It misses things (the limits are listed below and
 * pinned in raw-text-check.pin.test.ts). The words "ticked", "unticked" and "tick box" in the rules below, and each
 * finding's placeholder, belong to the paste screen's earlier preview; nothing shows them now.
 *
 * Names are found by what the word is, not by where it stands: a capitalized word is a name unless it is an ordinary
 * word, and the ordinary words are the ones the app's own cards write in lower case (the `Vocabulary`, built from the
 * cards at build time), plus the field's acronyms and a short closed list of everyday words (`EVERYDAY`). A word with a
 * clitic ("I'll", "We're", "Didn't", "Okafor's") is looked up by its stem ("I", "We", "Did", "Okafor"); a possessive or
 * other clitic is left in the text, outside the finding. A hyphenated word is known when every part is known or is a
 * common prefix (`PREFIXES`: "Pre-signing", "Co-counsel"), and at least one part is known; a prefix alone is no word.
 *
 * The rules, and no others:
 *  a. A name word is a capitalized word the vocabulary does not know and that is not a known acronym. It is a finding
 *     wherever it stands, ticked; a finding that is one all-capital word of five letters or fewer starts unticked (it
 *     may be an acronym the cards do not use).
 *  b. Consecutive capitalized words on one line, with only spaces (a no-break space counts as one), an initial's full
 *     stop, or lower-case name particles between two name words ("Ludwig van der Berg") between them, make a run. In a
 *     run the finding spans from its first name word to its last name word: known words between two name words join,
 *     known words before or after never do. In a run written in capitals each stretch of consecutive name words is its
 *     own finding ("IN NO EVENT SHALL BRIGHTWELL BE LIABLE" finds "BRIGHTWELL"). Initials directly before the first name
 *     word join it ("J. Okafor"), unless the first initial itself follows a capitalized word ("Option B. Priya").
 *  c. After a title (Mr, Mrs, Ms, Mx, Dr, Prof, Hon) the next capitalized word is a name word even when it is known.
 *  d. A capitalized known word in mid-sentence that is not everyday ("Grant", "Target"), among the words before a run's
 *     first name word, is offered unticked; two or more of them together are one such finding. Not a hyphenated word
 *     whose later parts are in lower case ("Exit-plan"): a name capitalizes each part ("Hadley-Orne").
 *  e. A signature is a name, ticked: a line of one to three capitalized words straight after a closing line ("Thanks,"),
 *     or after it and one blank line; or one to three capitalized words after a closing and a comma on the same line
 *     ("Thanks, June"; "Best regards, Will Okafor").
 *  f. A single word that is the first word of a found company, or the first or last word of a found multi-word name,
 *     shares that party's placeholder and tick box; a word that belongs to two different found names is its own name,
 *     and a word that belongs to one found company and to names takes the company's placeholder.
 *  g. A found name or company is found wherever the same words appear again.
 *  h. A capitalized known word (one the cards know or an everyday one, written as a word: "Mark", not "SHALL") is offered
 *     unticked, as its own finding, when it stands directly before or directly after a run's finding with only a space
 *     between ("Mark Okafor", "Jane Best"), or alone before a colon at the start of a line (a speaker label, "Mark: ok").
 *     Not offered: a word on the closed lists below (`NOT_BESIDE`: function words, defined terms, job titles, header and
 *     heading words, notes' opening verbs such as "Ask" and "Call"); a greeting or closing before a name ("Dear Priya")
 *     or as a label; a month or weekday with a digit beside it ("5 May Priya"); a word after which the run goes on to a
 *     defined term ("Brightwell Labs Data Processing Addendum", "Data Processing Agreement").
 *  i. In mid-sentence, a word written as a word ("Harding", not "HARDING") that the vocabulary knows only through an
 *     ending (`formsOf`: "hard" plus "ing"), not as itself (`Vocabulary.exactly`), is a name word, ticked. Not a
 *     hyphenated word. First in a sentence it is judged as before.
 *  j. A place or nationality on the closed lists (`COUNTRIES`, `REGIONS`, `DEMONYMS`; a multi-word place is one finding,
 *     "New York", "British Virgin Islands") is offered unticked, and is never part of a name's run; so is a place joined
 *     to a lower-case tail of known words, as one finding ("Delaware-based", "New York-based", "Chinese-owned"). Except: directly
 *     beside a name word, with only spaces between, it stays part of that name as any word would ("Dawn French"); after
 *     a title it is a name word ("Mr. England"); beside a company suffix it is part of the company ("Delaware Holdings
 *     LLC"). The places that are also common given names or surnames (`NAME_PLACES`: Georgia, Jordan, Washington…) are
 *     not on the list, and are read as any other word, unless joined to a tail that marks a place (`PLACE_TAILS`:
 *     "Georgia-based", not "Jordan-led"). The cost: "Georgia law" and "Washington courts" are still
 *     replaced by default, and a person named England or French standing alone is only offered.
 * Companies: a run whose word is a company suffix ("Inc", "LLC", "CORPORATION"), followed by a lower-case suffix, or by a
 * comma and a suffix that is the last capitalized word of its run ("Acme, Inc"; not "Priya Nair, Limited Partner"). In a
 * run written in capitals the company needs a name word before its suffix ("NOT LIMITED" is no company).
 * Amounts: a currency sign or code before a number, a code, magnitude or currency word (dollar, euro, pound) after it,
 * or a percent, ticked; a bare number of 1,000 or more written with thousands separators and no unit is offered unticked.
 * The placeholders this tool writes are masked before anything else looks at the text, so a replaced text is stable.
 *
 * Still missed, on purpose: a name typed entirely in lower case; a known-word name that stands alone, nowhere beside a
 * name word or as a speaker label ("Mark said they'd sign."; "Grant" first in a sentence); a name known only through an
 * ending first in its sentence ("Harding agreed."); a name the cards write in that very form ("Banks agreed."); a known
 * word written in capitals beside a name ("MARK OKAFOR" finds "OKAFOR"); names in scripts without capital letters;
 * street addresses; identity and account numbers; amounts written in words.
 * Offered only, not ticked, on purpose: a person's name that is a place or nationality on the list, standing alone
 * ("England said no.").
 */

export type IdKind = 'email' | 'amount' | 'link' | 'phone' | 'handle' | 'company' | 'name';

export interface Identifier {
  kind: IdKind;
  start: number;
  end: number;
  text: string;
  placeholder: string;
  /** False for a finding the learner sees but that starts unticked (a word that may be an ordinary one). */
  suggested: boolean;
  /** Set on a short form ("Brightwell" for "Brightwell Systems Inc"): the tick box it shares with its full form. */
  group?: string;
}

/** The words the check knows as ordinary ones. Without it there is no finding of names. */
export interface Vocabulary {
  /** Whether the word (in any case) is an ordinary word: one the cards write in lower case, or an everyday one. */
  knows(word: string): boolean;
  /**
   * Whether the word itself, lower-cased and with no ending taken off, is one the cards write in lower case or an
   * everyday one: "Hard" is, "Harding" (known only as "hard" plus an ending) is not. Rule i asks it.
   */
  exactly(word: string): boolean;
  /** Whether the all-capital word is an acronym the cards (or the field) use. */
  acronym(word: string): boolean;
}

export const OWN_TEXT_MIN = 40;

const words = (s: string) => s.trim().split(/\s+/);
const set = (s: string): ReadonlySet<string> => new Set(words(s));

// The closed lists. Each is a kind of word that is never a name by itself (rules a and h); EVERYDAY is all of them.

/** Function words, pronouns, auxiliaries (not "will" or "may"), question words and the adverbs that open a sentence. */
const FUNCTION = set(`
  a an the this that these those each every either neither both all any some no none such same other another own
  i me my mine myself we us our ours ourselves you your yours yourself yourselves he him his himself she her hers
  herself it its itself they them their theirs themselves one someone anyone everyone noone nobody everybody somebody
  something anything everything nothing many much more most few fewer less least several lot lots
  be am is are was were been being have has had having do does did done doing would shall should can could
  might must ought need needs let lets get gets got
  not yes also just only even still already again always never often sometimes usually perhaps maybe really very
  quite too so then now soon later earlier today tomorrow yesterday tonight here there where when why how what which who
  whom whose whether if unless because although though while whereas once since until till as than like
  and or but nor yet for of in on at to from by with without within into onto upon about above below over under after
  before during through throughout between among against across along around behind beyond near off out up down per via
  toward towards inside outside despite except besides beside past
  however therefore thus hence meanwhile otherwise instead additionally furthermore moreover overall finally first
  second third next last unfortunately fortunately hopefully ideally please sorry regarding re fw fwd ps
  following attached further accordingly separately alternatively importantly basically honestly frankly
`);
/** The auxiliaries that are also given names: everyday, but offered beside a name ("Will Okafor"). */
const NAME_AUXILIARIES = set('will may');
/** Greetings and closings: not offered before a name ("Dear Priya", "Thanks Priya") or as a label; after one they are ("Jane Best"). */
const GREET_CLOSE = set(`
  hi hello hey howdy hiya dear greetings good morning afternoon evening night best regards sincerely cheers kind warm
  warmest warmly thanks thank truly respectfully faithfully cordially wishes sir madam concern folks team
`);
/** Weekdays and months, with their abbreviations. */
const CALENDAR = set(`
  monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun
  january february march april may june july august september october november december
  jan feb mar apr jun jul aug sep sept oct nov dec
`);
const CALENDAR_OTHER = set('weekday weekend week month year quarter');
/** Verbs and words that open a sentence in an email ("Hope", "Mark" and "Will" stay offerable beside a name). */
const EMAIL_VERBS = set(`
  ask asked call called see saw send sent sign signed note noted make made go went come came give gave take took tell
  told say said think thought know knew want wanted hope look find found keep agree agreed confirm confirmed review
  reviewed check discuss discussed attach forward forwarded reply replied update updated meet met talk spoke write wrote
  read follow followed happy glad quick quickly great fine sure
`);
/** The verbs that open a note beside a name ("Ask Okafor", "Call Priya", "Per Lindqvist"): never offered there. */
const NOTE_VERBS = set('ask call email tell draft send cc bcc see per from to with for re fw fwd attn ping');
/** Email header words and memo headings. */
const HEADER = set(`
  from to cc bcc subject date sent importance attachments attachment reply-to attn
  background recommendation recommendations next steps step summary analysis overview issue issues question questions
  answer answers discussion conclusion conclusions option options section contact facts fact context purpose scope risk
  risks action actions item items notes note proposal timeline status executive memo memorandum privileged introduction
  appendix agenda minutes priority priorities decision decisions request requests response responses comments feedback
`);
/** Contract roles, defined terms and the common business nouns a run of them goes on with. */
const DEFINED = set(`
  renewal pricing price meeting update contract invoice payment deal project projects plan plans
  customer customers vendor vendors supplier suppliers licensor licensee licensees agreement agreements client clients
  company companies party parties provider providers buyer seller section sections exhibit exhibits schedule schedules
  software services service product products platform confidential information effective term terms fee fees order
  form forms master statement work amendment addendum provided whereas hereby herein
`);
/** Job titles, teams and signature-block words. */
const JOBS = set(`
  general counsel legal director manager officer president chief senior junior associate partner head vice attorney
  lawyer engineer founder co-founder cofounder owner executive finance sales marketing procurement engineering operations
  security privacy compliance board management support department hr ceo cfo cto coo gc vp
  paralegal treasurer analyst intern secretary supervisor co-chair
  fax tel attn suite apt ext mobile office direct
`);
/** Titles, clock words, chat words and drafting words. */
const OTHER = set(`
  mr mrs ms mx dr prof hon sr jr am pm
  ok okay pls thx awesome wonderful absolutely definitely certainly apparently totally indeed pretty kindly
  approximately yep nope
  capitalized capitalised defined
  determine determining suppose supposing ensure ensuring
`);

/** The words of warranty disclaimers, limitations of liability and indemnities that the cards do not write. */
const BOILERPLATE = set(`
  incidental noninfringement howsoever whatsoever notwithstanding foregoing hereof hereto hereunder thereof therein thereto
  thereunder aforesaid hereinafter witnesseth wilful indemnified esq
`);
/** Forms the cards use (or a contract does) that the vocabulary knows only through an ending: without them rule i would make them names. */
const ENDING_FORMS = set('united functioning commons enterprises indemnifying');

/**
 * Everyday words the cards may not use: all of the closed lists above. A closed list. Such a word is never a name by
 * itself; it is offered unticked only beside a name or as a speaker label (rule h), or found on a signature line (rule e).
 */
export const EVERYDAY: ReadonlySet<string> = new Set([
  ...FUNCTION,
  ...NAME_AUXILIARIES,
  ...GREET_CLOSE,
  ...CALENDAR,
  ...CALENDAR_OTHER,
  ...EMAIL_VERBS,
  ...NOTE_VERBS,
  ...HEADER,
  ...DEFINED,
  ...JOBS,
  ...OTHER,
  ...BOILERPLATE,
  ...ENDING_FORMS,
]);

/** The words never offered beside a name (rule h), wherever they stand. */
const NOT_BESIDE: ReadonlySet<string> = new Set([...FUNCTION, ...CALENDAR_OTHER, ...NOTE_VERBS, ...HEADER, ...DEFINED, ...JOBS, ...OTHER]);

/** A line that is only a closing ("Thanks,", "Best regards", "Sincerely"): its words, and at least one of the core ones. */
const CLOSING_WORDS = set('thanks thank you best regards kind warm warmest warmly sincerely cheers many respectfully faithfully yours truly all the wishes with');
const CLOSING_CORE = set('thanks thank best regards sincerely cheers respectfully faithfully warmly');
/** Words after a closing and a comma that address a group, not a person ("Thanks, All"). */
const GROUP_WORDS = set('all everyone everybody team folks again guys');

/** The field's commonest acronyms, known even where the cards do not use them, and clock and time-zone words. */
const FIELD_ACRONYMS = new Set(
  words(`NDA MSA SOW SLA GDPR CCPA HIPAA SAAS API SDK IP USA FAQ ASAP FYI CEO CFO CTO COO GC VP PDF URL DPA EULA PII TBD EMEA APAC
    AM PM EST EDT CST CDT MST MDT PST PDT PT ET CT MT UTC GMT BST CET CEST IST AEST AEDT JST SGT HKT`),
);

/**
 * The common prefixes of a hyphenated word ("Pre-signing", "Co-counsel", "Sub-processor"). A part of a hyphenated word
 * that is one of them counts as known, but only as a part: standing alone, "Pre" is a word like any other.
 */
const PREFIXES = set(`
  pre post non co re sub anti multi mid cross inter intra self semi counter over under ex in out off on up pro quasi
`);

/** The forms of a word the vocabulary is asked about: the word, and the word without a final s, es, ed or ing (or ing made e). */
function formsOf(word: string): string[] {
  const w = word.toLowerCase().replace(/’/g, "'");
  const out = [w];
  const stem = (s: string) => {
    if (s.length >= 3) out.push(s);
  };
  if (w.endsWith('ing')) {
    stem(w.slice(0, -3));
    if (w.length - 3 >= 3) out.push(w.slice(0, -3) + 'e');
  }
  if (w.endsWith('ed')) stem(w.slice(0, -2));
  if (w.endsWith('es')) stem(w.slice(0, -2));
  if (w.endsWith('s')) stem(w.slice(0, -1));
  return out;
}

const inList = (list: ReadonlySet<string>, word: string) => formsOf(word).some((f) => list.has(f));
const everyday = (word: string) => inList(EVERYDAY, word);

/** The vocabulary the check uses, from what the cards hold (`vocabularyData` in content/vocabulary.ts makes `data`). */
export function vocabularyOf(data: { words: readonly string[]; acronyms: readonly string[] }): Vocabulary {
  const known = new Set(data.words);
  const acronyms = new Set(data.acronyms);
  return {
    knows: (word) => formsOf(word).some((f) => known.has(f) || EVERYDAY.has(f)),
    exactly: (word) => {
      const w = word.toLowerCase().replace(/’/g, "'");
      return known.has(w) || EVERYDAY.has(w);
    },
    acronym: (word) => acronyms.has(word) || FIELD_ACRONYMS.has(word),
  };
}

/** A clitic at the end of a word: "'ll", "'re", "'ve", "'d", "'m", "'s" or "n't", straight or curly. */
const CLITIC = /(?:['’](?:ll|re|ve|d|m|s)|n['’]t)$/iu;
/** The negatives whose stem is not what is left: "Can't" is "can", "Won't" is "will". */
const IRREGULAR_NOT: Record<string, string> = { "can't": 'can', "won't": 'will', "shan't": 'shall' };

/** The part of a word that is in the text as the word (the span), and the word the vocabulary is asked about. */
function stemOf(word: string): { span: string; ask: string } {
  const irregular = IRREGULAR_NOT[word.toLowerCase().replace(/’/g, "'")];
  if (irregular) return { span: word, ask: irregular };
  const span = word.replace(CLITIC, '');
  return span === '' ? { span: word, ask: word } : { span, ask: span };
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
/** A handle: "@" then letters, digits, dots or underscores, not part of an email. */
const HANDLE = /(?<![\p{L}\p{N}._%+-])@[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*/gu;

const NUM = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;
const CODE = String.raw`(?:USD|EUR|GBP|CAD|AUD|JPY|CHF|CNY|INR)`;
const MAGNITUDE = String.raw`(?:thousand|million|billion|bn|k|m)`;
/** A currency named in words after a number ("300,000 dollars", "a 90,000 dollar fee"). */
const CURRENCY_WORD = String.raw`(?:dollars?|euros?|pounds?)`;
const AMOUNT = new RegExp(
  [
    // a number followed by a currency word, with an optional magnitude between (C4)
    String.raw`(?<![\p{L}\p{N}.,])${NUM}\s?(?:${MAGNITUDE}\s)?${CURRENCY_WORD}(?![\p{L}\p{N}])`,
    // a currency sign or code before a number, with an optional magnitude after it
    String.raw`(?:[$€£¥]|(?<![\p{L}])${CODE}(?![\p{L}]))\s?${NUM}(?:\s?${MAGNITUDE}(?![\p{L}]))?`,
    // a number followed by a currency code
    String.raw`(?<![\p{L}\p{N}.,])${NUM}\s?${CODE}(?![\p{L}])`,
    // a number followed by a magnitude word or letter
    String.raw`(?<![\p{L}\p{N}.,])${NUM}\s?${MAGNITUDE}(?![\p{L}\p{N}])`,
    // a percent
    String.raw`(?<![\p{L}\p{N}.,])${NUM}\s?%`,
  ].join('|'),
  'giu',
);

/**
 * A bare number of 1,000 or more written with thousands separators and no unit ("2,000,000 per claim"): offered
 * unticked as an amount (C4), since it may be a count. A sign, code, magnitude or currency word beside it makes it an
 * AMOUNT, found first.
 */
const BARE_LARGE = /(?<![\p{L}\p{N}.,$€£¥-])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\p{L}\p{N}%]|[.,]\d)/gu;

/** What this tool writes in place of a finding. It is masked before anything else is looked for, so it is never found again. */
const PLACEHOLDER = /(?<![\p{L}\p{N}])(?:Name|Company) [A-Z]{1,2}(?![\p{L}\p{N}])|\[(?:email|amount|phone|link|handle)\]/gu;
/** The placeholders this tool writes that are in `text`, in text order: `Name A`, `Company B`, `[email]`, `[amount]`, `[phone]`, `[link]`, `[handle]`. */
export const placeholdersIn = (text: string): string[] => [...text.matchAll(PLACEHOLDER)].map((h) => h[0]);
/** What a placeholder is masked with: a character that is no letter, digit, space or punctuation mark. */
const MASK = '\ue000';

const SCHEME_LINK = /(?:https?:\/\/|www\.)[^\s<>"]+/giu;
const TLD_LIST = [
  'com', 'org', 'net', 'io', 'co', 'ai', 'example', 'edu', 'gov', 'app', 'dev', 'uk', 'de', 'fr', 'ca', 'us', 'au', 'in', 'eu',
  'info', 'biz', 'tech', 'cloud', 'nl', 'ch', 'se', 'it', 'es', 'me', 'xyz', 'ly', 'tv', 'legal', 'health', 'law',
];
const TLD2_LIST = ['co', 'com', 'org', 'ac', 'gov', 'net'].flatMap((a) => ['uk', 'au', 'nz', 'in', 'jp', 'za'].map((b) => `${a}\\.${b}`));
const upper = (xs: string[]) => xs.map((x) => x.toUpperCase());
const capital = (xs: string[]) => xs.map((x) => x[0].toUpperCase() + x.slice(1));
// An ending counts in lower case or in capitals ("ACME.COM"). Written "Com" it counts only after a label that starts with a
// capital ("Acme.Com"), so that "done.In the end" is not a link.
const TLD = `(?:${TLD_LIST.join('|')}|${upper(TLD_LIST).join('|')}|(?<=\\p{Lu}[\\p{L}\\p{N}-]*\\.)(?:${capital(TLD_LIST).join('|')}))`;
const TLD2 = `(?:${TLD2_LIST.join('|')}|${upper(TLD2_LIST).join('|')})`;
const BARE_LINK = new RegExp(
  `(?<![@\\p{L}\\p{N}.-])(?:[\\p{L}\\p{N}-]+\\.)+(?:${TLD2}|${TLD}(?!\\.\\p{L}))(?![\\p{L}\\p{N}-])(?:/[^\\s<>"]*)?`,
  'gu',
);
const PHONE = /(?<![\p{L}\p{N}.,$€£¥-])\+?\(?\d[\d ().-]{5,}\d(?![\p{L}\p{N}])/gu;

/** A space inside a run: a space, a tab, a no-break space or a narrow no-break space. */
const SP = '[ \\t\\u00a0\\u202f]';
const SPACES = new RegExp(`^${SP}+$`, 'u');
const INITIAL_GAP = new RegExp(`^\\.${SP}*$`, 'u');
/** Lower-case particles between two name words ("Ludwig van der Berg", "Maria de la Cruz"): they join the run. */
const PARTICLE_GAP = new RegExp(`^${SP}+(?:(?:van|von|der|den|de|del|della|di|da|du|dos|das|la|le|ter|ten|bin|ibn|al|el)${SP}+){1,3}$`, 'u');

// Company suffixes, as written: the usual form or all capitals ("Inc", "INC"; "plc", "PLC"), never any other case.
const SUFFIX_FORMS = ['Inc', 'LLC', 'Ltd', 'Corp', 'Corporation', 'GmbH', 'plc', 'LLP', 'LP', 'Co', 'AG', 'SA', 'BV', 'Pty', 'Limited', 'Incorporated'];
const SUFFIXES = new Set([...SUFFIX_FORMS, ...upper(SUFFIX_FORMS)]);
/** The suffixes that end a company in the middle of a run written as words ("Acme Corporation Board"): never an English word. */
const STRONG_SUFFIXES = new Set(['Inc', 'LLC', 'Ltd', 'Corp', 'Corporation', 'GmbH', 'plc', 'LLP', 'BV', 'Pty']);
// In lower case only the suffixes that are no English word: "limited", "co" or "sa" after a capitalized word is prose
// ("Spend limited time"), not a company.
const LOWER_SUFFIXES = ['inc', 'llc', 'ltd', 'corp', 'gmbh', 'plc', 'llp', 'lp', 'bv', 'pty'];
const LOWER_SUFFIX = new RegExp(`${SP}(${LOWER_SUFFIXES.join('|')})(?![\\p{L}\\p{N}-])`, 'uy');
// the suffix after a comma is the last capitalized word of its run: "Priya Nair, Limited Partner" is no company
const COMMA_SUFFIX = new RegExp(`,${SP}?(${[...SUFFIXES].join('|')})(?![\\p{L}-])(?!${SP}+\\p{Lu})`, 'uy');
/** Words that open a sentence or join a clause: never the front of a company ("The Inc" is no company). */
const FUNCTION_WORDS = set('i no the a an our their this that these those we my your his her its they he she it if when while after before and but or so then also however in on at to of for from by with');
/** Honorifics: never a finding and never part of a span. The capitalized word after one is a name word. */
const TITLES = set('mr mrs ms mx dr prof hon');

const CAP_WORD = /(?<![\p{L}\p{N}])\p{Lu}\p{L}*(?:[-'’]\p{L}+)*/gu;
/** A word written as a word is ("Grant", "Co-Founder"), not as an acronym or a brand ("SaaS", "AI-use"): only these are offered by rules d and h. */
const TITLE_CASE = /^\p{Lu}\p{Ll}*(?:['’-]\p{L}\p{Ll}*)*$/u;
const isAllCaps = (w: string) => w.length > 1 && !/\p{Ll}/u.test(w);

// ---- Places and nationalities (rule j) ----

/** A closed list, one entry per line: the countries, by their common English names. */
const COUNTRIES = `
Afghanistan|Albania|Algeria|Andorra|Angola|Antigua and Barbuda|Argentina|Armenia|Australia|Austria|Azerbaijan|Bahamas
Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia and Herzegovina|Bosnia|Botswana|Brazil
Brunei|Bulgaria|Burkina Faso|Burundi|Cabo Verde|Cape Verde|Cambodia|Cameroon|Canada|Central African Republic|Chad|Chile
China|Colombia|Comoros|Congo|Democratic Republic of the Congo|Costa Rica|Côte d'Ivoire|Ivory Coast|Croatia|Cuba|Cyprus
Czechia|Czech Republic|Denmark|Djibouti|Dominica|Dominican Republic|Ecuador|Egypt|El Salvador|Equatorial Guinea|Eritrea
Estonia|Eswatini|Swaziland|Ethiopia|Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Grenada|Guatemala
Guinea|Guinea-Bissau|Guyana|Haiti|Honduras|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy|Jamaica|Japan
Jordan|Kazakhstan|Kenya|Kiribati|Kosovo|Kuwait|Kyrgyzstan|Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein
Lithuania|Luxembourg|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Marshall Islands|Mauritania|Mauritius|Mexico
Micronesia|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar|Burma|Namibia|Nauru|Nepal|Netherlands|Holland
New Zealand|Nicaragua|Niger|Nigeria|North Korea|North Macedonia|Macedonia|Norway|Oman|Pakistan|Palau|Palestine|Panama
Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Qatar|Romania|Russia|Rwanda|Saint Kitts and Nevis|Saint Lucia
Saint Vincent and the Grenadines|Samoa|San Marino|São Tomé and Príncipe|Saudi Arabia|Senegal|Serbia|Seychelles
Sierra Leone|Singapore|Slovakia|Slovenia|Solomon Islands|Somalia|South Africa|South Korea|Korea|South Sudan|Spain
Sri Lanka|Sudan|Suriname|Sweden|Switzerland|Syria|Taiwan|Tajikistan|Tanzania|Thailand|Timor-Leste|East Timor|Togo|Tonga
Trinidad and Tobago|Tunisia|Turkey|Türkiye|Turkmenistan|Tuvalu|Uganda|Ukraine|United Arab Emirates|United Kingdom
United States|United States of America|America|Uruguay|Uzbekistan|Vanuatu|Vatican City|Venezuela|Vietnam|Yemen|Zambia
Zimbabwe|Great Britain|Britain|Puerto Rico|Greenland
`;
/** The fifty states and the District of Columbia; the Canadian provinces and territories; the other places a contract names. */
const REGIONS = `
Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana
Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska
Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania
Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming
District of Columbia|Alberta|British Columbia|Manitoba|New Brunswick|Newfoundland and Labrador|Newfoundland|Nova Scotia
Ontario|Prince Edward Island|Quebec|Québec|Saskatchewan|Yukon|Nunavut|Northwest Territories
England|Scotland|Wales|Northern Ireland|European Union|Hong Kong|Macau|Cayman Islands|British Virgin Islands|Bermuda
Jersey|Guernsey|Isle of Man|Gibraltar|Cayman
`;
/** The nationalities of the countries and regions a contract commonly names; each also counts with a plural s. */
const DEMONYMS = `
American|British|English|Scottish|Welsh|Irish|Northern Irish|Dutch|German|French|Swiss|Spanish|Italian|Chinese|Japanese
Indian|Canadian|Australian|European|Mexican|Brazilian|Russian|Korean|South Korean|Saudi|Emirati|Israeli|Turkish|Polish
Swedish|Norwegian|Danish|Finnish|Belgian|Austrian|Portuguese|Greek|Singaporean|Indonesian|Thai|Vietnamese|Malaysian
Filipino|Argentine|Argentinian|Chilean|Colombian|Peruvian|Nigerian|South African|Egyptian|Kenyan|Pakistani|Bangladeshi
Taiwanese|Czech|Hungarian|Romanian|Ukrainian|Luxembourgish|Icelandic|Scandinavian|Asian|African|Latin American
North American|New Zealander|Qatari|Kuwaiti|Iranian|Iraqi|Californian|Texan
`;
/**
 * Places that are also common given names or surnames: not on the list at all. They are read as any other word, so
 * "Jordan said no." finds Jordan, ticked; the cost is that "Georgia law" and "Washington courts" are replaced by default.
 * (Some are cities, not on the list anyway; they are named here so the ruling reads whole.)
 */
const NAME_PLACES = new Set(
  `Georgia|Jordan|Chad|Israel|India|Virginia|Carolina|Dakota|Kenya|Montana|Alberta|Washington|Holland|Jersey|Florence
  |Victoria|Lincoln|Jackson|Madison|Austin|Houston|Dallas|Paris|Sydney|Adelaide|Chelsea|Brooklyn|Savannah|Charlotte|Regina
  |Kingston|Hamilton|Columbia|America|Indiana`.split('|').map((w) => w.trim()),
);
const entries = (list: string) => list.split(/[|\n]/).map((w) => w.trim()).filter((w) => w !== '' && !NAME_PLACES.has(w));
const PLACE_ENTRIES = [...entries(COUNTRIES), ...entries(REGIONS)];
const DEMONYM_ENTRIES = entries(DEMONYMS);
/** An entry as a pattern: its words with spaces between, its apostrophe straight or curly. */
const placePattern = (w: string) =>
  w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]").replace(/ /g, `${SP}+`);
/** Each entry as written and in capitals, longest first, with a plural s on a nationality. */
const PLACE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[
    ...[...PLACE_ENTRIES, ...upper(PLACE_ENTRIES)].map((w) => [w, placePattern(w)]),
    ...[...DEMONYM_ENTRIES, ...upper(DEMONYM_ENTRIES)].map((w) => [w, `${placePattern(w)}(?:s|S)?`]),
  ]
    .sort((a, b) => b[0].length - a[0].length)
    .map(([, p]) => p)
    .join('|')})(?![\\p{L}\\p{N}])`,
  'gu',
);
/** Whether a whole text is one place or nationality of the closed lists (rule j), as written or in capitals. A common-name place is not. */
export const isPlaceName = (text: string): boolean => new RegExp(`^(?:${PLACE.source})$`, 'u').test(text);
/** The tails that make a place of a common-name place ("Georgia-based"), and never of a person ("Jordan-led"). */
const PLACE_TAILS = ['based', 'registered', 'incorporated', 'domiciled', 'headquartered', 'law'];
const NAME_PLACE_TAILED = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[...NAME_PLACES, ...upper([...NAME_PLACES])].map(placePattern).join('|')})(?=-(?:${PLACE_TAILS.join('|')})(?![\\p{L}\\p{N}-]))`,
  'gu',
);
/** A lower-case tail after a place: a hyphen and lower-case words joined by hyphens ("-based", "-law-governed"). */
const LOWER_TAIL = /^(?:-\p{Ll}+)+$/u;

/**
 * Rule j: the places and nationalities in the text, each one finding offered unticked, and their words marked so no
 * name's run takes them in. A place directly beside a name word (only spaces between) is left as it was, part of that
 * name; so is one after a title, whose word is a name word. A company takes a place beside its suffix (`companyStart`).
 */
function placesOf(raw: string, m: string, toks: Tok[], v: Vocabulary): Candidate[] {
  const out: Candidate[] = [];
  const byStart = new Map(toks.map((t, i) => [t.start, i]));
  const spans: [number, number][] = [];
  const hits = [...m.matchAll(PLACE)].map((h) => ({ at: h.index!, end: h.index! + h[0].length, named: false }));
  // a common-name place counts only with a tail that marks a place ("Georgia-based")
  for (const h of m.matchAll(NAME_PLACE_TAILED)) hits.push({ at: h.index!, end: h.index! + h[0].length, named: true });
  for (const { at, end, named } of hits) {
    const i = byStart.get(at);
    if (i === undefined) continue;
    let j = i;
    while (j + 1 < toks.length && toks[j + 1].start < end) j++;
    // the place is whole words of the text, or a place and a lower-case tail of known words ("Delaware-based",
    // "New York-based"); a tail with a capital or an unknown word ("Delaware-Okafor") leaves the word as it was
    const tail = m.slice(end, toks[j].end);
    if (tail !== '' && !named && !(LOWER_TAIL.test(tail) && tail.slice(1).split('-').every((p) => v.knows(p)))) continue;
    if (named && tail === '') continue;
    spans.push([i, j]);
  }
  const inPlace = new Uint8Array(toks.length);
  for (const [i, j] of spans) inPlace.fill(1, i, j + 1);
  const nameBeside = (k: number, a: number, b: number) =>
    k >= 0 && k < toks.length && !inPlace[k] && toks[k].name && SPACES.test(m.slice(Math.min(a, b), Math.max(a, b)));
  for (const [i, j] of spans) {
    const own = toks.slice(i, j + 1);
    if (own.some((t) => t.forced || t.title)) continue;
    if (nameBeside(i - 1, toks[i - 1]?.end ?? 0, toks[i].start) || nameBeside(j + 1, toks[j].end, toks[j + 1]?.start ?? 0)) continue;
    for (const t of own) Object.assign(t, { place: true, name: false, maybe: false, known: false });
    out.push(cand(raw, toks[i].start, toks[j].end, 'name', false));
  }
  return out;
}

interface Tok {
  text: string;
  /** The word the vocabulary is asked about: the text without a clitic ("Can't" is "can"). */
  ask: string;
  start: number;
  end: number;
  title: boolean;
  /** A word that is a name (rules a and c). */
  name: boolean;
  /** A name word only because it follows a title (rule c). */
  forced: boolean;
  /** A known capitalized word in mid-sentence that is not everyday (rule d). */
  maybe: boolean;
  /** A known word written as a word, not a name, acronym, suffix or letter: what rule h may offer. */
  known: boolean;
  /** A single capital letter (an initial). */
  letter: boolean;
  caps: boolean;
  /** Directly after one of this tool's placeholders, with only spaces between: the words after a replaced name. */
  afterMask: boolean;
  /** A word of a place or nationality offered unticked (rule j): no name word, and never part of a name's run. */
  place: boolean;
}

// A full stop that does not end a sentence: a title, "e.g.", "vs.", a company suffix, an initial, or a month or weekday's abbreviation.
const ABBREVIATION =
  /(?<![\p{L}\p{N}])(?:mr|mrs|ms|mx|dr|prof|hon|sr|jr|vs|v|cf|etc|no|inc|ltd|co|corp|e\.g|i\.e|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\.$/iu;
const INITIAL = /(?<![\p{L}\p{N}])\p{Lu}\.$/u;
/** What may come before the first word of a line: white space, and a list marker ("1.", "-", "(a)"). */
const LINE_LEAD = new RegExp(`^${SP}*(?:(?:\\d{1,3}[.)]|[-*•–—>]|\\([\\p{L}\\p{N}]{1,3}\\))${SP}+)?$`, 'u');
const IS_SP = new RegExp(`${SP}`, 'u');
const AFTER_MASK = new RegExp(`\ue000${SP}+$`, 'u');

/** Whether the word at `start` stands in mid-sentence: not first in its sentence or line, and not after a colon or an opening quotation mark. */
function midSentence(m: string, start: number): boolean {
  const lineStart = m.lastIndexOf('\n', start - 1) + 1;
  if (start - lineStart <= 12 && LINE_LEAD.test(m.slice(lineStart, start))) return false;
  let j = start;
  while (j > lineStart && IS_SP.test(m[j - 1])) j--;
  const c = m[j - 1];
  if (c === ':' || c === '"' || c === '“' || c === '‘' || (c === "'" && j === start)) return false;
  let k = j;
  while (k > lineStart && /["'”’)\]]/.test(m[k - 1])) k--;
  if (!/[.!?]/.test(m[k - 1] ?? '')) return true;
  if (m[k - 1] !== '.') return false;
  // "Mr. Chen", "e.g. Globex", "Priya R. Nair": the full stop does not end the sentence
  const before = m.slice(Math.max(0, k - 8), k);
  return ABBREVIATION.test(before) || INITIAL.test(before);
}

interface Candidate {
  suggested?: boolean;
  /** The words whose placeholder this finding shares, when they are not its own (a short form shares its party's). */
  labelKey?: string;
  /** The tick box of the full form a short form belongs to. */
  group?: string;
  kind: IdKind;
  start: number;
  end: number;
  text: string;
}

const cand = (text: string, start: number, end: number, kind: IdKind, suggested = true): Candidate => ({
  kind,
  start,
  end,
  text: text.slice(start, end),
  suggested,
});

/** The capitalized words of the masked text outside `skip` (emails, links, handles), with what each one is. */
function tokensOf(m: string, skip: Candidate[], v: Vocabulary): Tok[] {
  const out: Tok[] = [];
  const blocked = new Uint8Array(m.length);
  for (const s of skip) blocked.fill(1, s.start, s.end);
  let titled = false;
  let prevEnd = -1;
  for (const hit of m.matchAll(CAP_WORD)) {
    const start = hit.index!;
    // a clitic is not part of the word: "Ortiz's" is the word "Ortiz", "I'll" is "I", "Didn't" is "Did"
    const { span: text, ask } = stemOf(hit[0]);
    const end = start + text.length;
    if (blocked[start] || blocked[end - 1]) {
      titled = false;
      continue;
    }
    // the word straight after a title ("Mr. Grant", "Dr Best") is a name word whatever it is
    const afterTitle = titled && new RegExp(`^\\.?${SP}*$`, 'u').test(m.slice(prevEnd, start));
    titled = false;
    const title = TITLES.has(text.toLowerCase());
    prevEnd = end;
    const caps = isAllCaps(text);
    if (title) {
      titled = true;
      out.push({ text, ask, start, end, title, name: false, forced: false, maybe: false, known: false, letter: false, caps, afterMask: false, place: false });
      continue;
    }
    const letter = ask.length === 1;
    const suffix = SUFFIXES.has(text);
    // an acronym's plural ("NDAs") is the acronym; a hyphenated word is known when every part is ("AI-use", "Co-Founder")
    const acronymOf = (w: string) => (isAllCaps(w) && v.acronym(w)) || (/^\p{Lu}{2,}s$/u.test(w) && v.acronym(w.slice(0, -1)));
    const acronym = acronymOf(ask);
    // a part that is a common prefix counts as known as a part ("Pre-signing"), so long as some other part is a known word
    const parts = ask.split(/-/);
    const partKnown = (p: string) => v.knows(p) || acronymOf(p);
    const hyphenKnown =
      parts.length > 1 && parts.every((p) => p !== '' && (partKnown(p) || PREFIXES.has(p.toLowerCase()))) && parts.some(partKnown);
    const knownWord = v.knows(ask) || hyphenKnown;
    const mid = midSentence(m, start);
    // rule i: in mid-sentence, a word written as a word that the vocabulary knows only through an ending ("Harding")
    const byEnding = knownWord && parts.length === 1 && !acronym && !letter && !suffix && TITLE_CASE.test(text) && !v.exactly(ask) && mid;
    const name = !letter && !suffix && (afterTitle || (!knownWord && !acronym) || byEnding);
    const plain = !name && knownWord && !acronym && !letter && !suffix && TITLE_CASE.test(text);
    // a hyphenated word whose later parts are in lower case ("Exit-plan") is no name: a name capitalizes each part
    const lowerTail = parts.length > 1 && parts.slice(1).every((p) => /^\p{Ll}/u.test(p));
    const maybe = plain && !everyday(ask) && !lowerTail && mid;
    const afterMask = AFTER_MASK.test(m.slice(Math.max(0, start - 8), start));
    out.push({ text, ask, start, end, title, name, forced: name && afterTitle, maybe, known: plain, letter, caps, afterMask, place: false });
  }
  return out;
}

/** Runs of capitalized words on one line with only spaces (or an initial's full stop, or name particles) between them. A title ends a run. */
function runsOf(m: string, toks: Tok[]): Tok[][] {
  const runs: Tok[][] = [];
  let cur: Tok[] = [];
  const flush = () => {
    if (cur.length) runs.push(cur);
    cur = [];
  };
  for (const t of toks) {
    if (t.title) {
      flush();
      continue;
    }
    const prev = cur[cur.length - 1];
    if (prev) {
      const gap = m.slice(prev.end, t.start);
      // only spaces (or an initial's full stop, or particles between two name words): a line break, a comma or any other mark ends the run
      const joins = SPACES.test(gap) || (prev.letter && INITIAL_GAP.test(gap)) || (prev.name && t.name && PARTICLE_GAP.test(gap));
      if (!joins) flush();
    }
    cur.push(t);
  }
  flush();
  return runs;
}

/** A run written in capitals: every word in it is in capitals or an initial. */
const capsRun = (run: Tok[]) => run.some((t) => t.caps) && run.every((t) => t.caps || t.letter);

/** Where a company's words start in `body`: its first name word, else (unless a name word is required) its first word that is not everyday. */
function companyStart(body: Tok[], needName: boolean): number {
  // a place beside a company suffix is part of the company ("Delaware Holdings LLC")
  const k = body.findIndex((t) => t.name || t.place);
  if (k !== -1 || needName) return k;
  const j = body.findIndex((t) => !everyday(t.text));
  if (j !== -1) return j;
  // keep one word before the suffix ("Software AG"), unless it is a function word ("The Inc")
  if (body.length === 0 || FUNCTION_WORDS.has(body[body.length - 1].text.toLowerCase())) return -1;
  return body.length - 1;
}

/** Companies: words of a run up to a suffix in it, or a run followed by a lower-case suffix or a comma and one. */
function companies(raw: string, m: string, runs: Tok[][]): Candidate[] {
  const out: Candidate[] = [];
  for (const run of runs) {
    const caps = capsRun(run);
    let from = 0;
    let endsInSuffix = false;
    for (let i = 1; i < run.length; i++) {
      const t = run[i];
      if (!SUFFIXES.has(t.text)) continue;
      const atEnd = i === run.length - 1;
      // in the middle of a run only a suffix that is no English word ends a company, or any suffix in a run in capitals
      if (!atEnd && !caps && !STRONG_SUFFIXES.has(t.text)) continue;
      if (atEnd) endsInSuffix = true;
      const body = run.slice(from, i);
      // in capitals, or in the middle of a run, the company needs a name word: "NOT LIMITED" is no company
      const k = companyStart(body, caps || !atEnd);
      if (k === -1) continue;
      out.push(cand(raw, body[k].start, t.end, 'company'));
      from = i + 1;
    }
    if (endsInSuffix || from >= run.length) continue;
    const last = run[run.length - 1];
    LOWER_SUFFIX.lastIndex = last.end;
    const lower = LOWER_SUFFIX.exec(m);
    COMMA_SUFFIX.lastIndex = last.end;
    const comma = lower ? null : COMMA_SUFFIX.exec(m);
    if (!lower && !comma) continue;
    const body = run.slice(from);
    const k = companyStart(body, caps);
    if (k === -1) continue;
    out.push(cand(raw, body[k].start, last.end + (lower ?? comma)![0].length, 'company'));
  }
  return out;
}

const DIGIT_BEFORE = new RegExp(`\\d${SP}*$`, 'u');
const DIGIT_AFTER = new RegExp(`^${SP}*\\d`, 'u');

/** Whether the word at `start`..`end` is a month or weekday with a digit beside it: part of a date. */
const datePart = (m: string, start: number, end: number) =>
  inList(CALENDAR, m.slice(start, end)) && (DIGIT_BEFORE.test(m.slice(Math.max(0, start - 4), start)) || DIGIT_AFTER.test(m.slice(end, end + 4)));

/** Rule h: whether the known word `t` is offered beside a finding of its run, standing on `side` of it. */
function offeredBeside(m: string, run: Tok[], i: number, side: 'before' | 'after'): boolean {
  const t = run[i];
  if (!t || !t.known) return false;
  // only a space between it and the finding: in a run, a known word beside a finding is joined to it by spaces alone
  // (an initial's full stop follows a letter, and particles join two name words)
  if (inList(NOT_BESIDE, t.ask)) return false;
  if (side === 'before' && inList(GREET_CLOSE, t.ask)) return false;
  // a date: "5 May Priya", "Priya Friday 3"
  if (datePart(m, t.start, t.end)) return false;
  // a document's words beside a name: "Brightwell Labs Data Processing Addendum"
  if (run.slice(i + 1).some((u) => inList(DEFINED, u.ask))) return false;
  return true;
}

/** Rule b's initials: the index where a finding starting at the name word `i` starts, with initials directly before it. */
function withInitials(m: string, run: Tok[], i: number): number {
  let a = i;
  while (a > 0 && run[a - 1].letter && INITIAL_GAP.test(m.slice(run[a - 1].end, run[a].start))) a--;
  // "Option B. Priya": an initial that follows a capitalized word is no initial
  return a > 0 ? i : a;
}

/** Names from runs (rules a, b, c), the known words offered unticked before them (rule d), and those offered beside them (rule h). */
function names(raw: string, m: string, runs: Tok[][]): { named: Candidate[]; maybe: Candidate[]; beside: Candidate[] } {
  const named: Candidate[] = [];
  const maybe: Candidate[] = [];
  const beside: Candidate[] = [];
  for (const run of runs) {
    // the stretches of the run that are findings: in capitals each stretch of name words, otherwise first to last name word
    const stretches: [number, number][] = [];
    if (capsRun(run)) {
      for (let i = 0; i < run.length; i++) {
        if (!run[i].name) continue;
        let j = i;
        while (j + 1 < run.length && run[j + 1].name) j++;
        stretches.push([i, j]);
        i = j;
      }
    } else {
      const first = run.findIndex((t) => t.name);
      if (first !== -1) stretches.push([first, run.findLastIndex((t) => t.name)]);
    }
    for (const [i, j] of stretches) {
      const a = withInitials(m, run, i);
      const nameToks = run.slice(i, j + 1).filter((t) => t.name);
      const only = a === i && nameToks.length === 1 ? nameToks[0] : null;
      // one short all-capital word may be an acronym the cards do not use: offered, unticked
      const unsure = only !== null && only.caps && only.text.length <= 5 && !only.forced;
      named.push(cand(raw, run[a].start, run[j].end, 'name', !unsure));
      if (a > 0 && offeredBeside(m, run, a - 1, 'before')) beside.push(cand(raw, run[a - 1].start, run[a - 1].end, 'name', false));
      if (j + 1 < run.length && offeredBeside(m, run, j + 1, 'after')) beside.push(cand(raw, run[j + 1].start, run[j + 1].end, 'name', false));
    }
    // the words before the first finding: a known, not everyday word in mid-sentence is offered unticked (not after a
    // placeholder: those words came after a name, and a replaced text is found as it was)
    const pre = run[0].afterMask ? [] : run.slice(0, stretches.length ? withInitials(m, run, stretches[0][0]) : run.length);
    const p = pre.findIndex((t) => t.maybe);
    if (p !== -1) {
      let q = pre.length - 1;
      while (!pre[q].maybe) q--;
      maybe.push(cand(raw, pre[p].start, pre[q].end, 'name', false));
    }
  }
  return { named, maybe, beside };
}

const LABEL_LEAD = new RegExp(`^${SP}*$`, 'u');

/** Rule h's speaker labels: a known word alone before a colon at the start of a line ("Mark: ok"), offered unticked. */
function speakers(raw: string, m: string, toks: Tok[]): Candidate[] {
  const out: Candidate[] = [];
  for (const t of toks) {
    if (!t.known || m[t.end] !== ':' || inList(NOT_BESIDE, t.ask) || inList(GREET_CLOSE, t.ask)) continue;
    const lineStart = m.lastIndexOf('\n', t.start - 1) + 1;
    if (LABEL_LEAD.test(m.slice(lineStart, t.start))) out.push(cand(raw, t.start, t.end, 'name', false));
  }
  return out;
}

const SIGNATURE_WORD = /^\p{Lu}[\p{L}'’-]*\.?$/u;
const isClosing = (s: string) => {
  const lw = s === '' ? [] : s.toLowerCase().split(/\s+/);
  return lw.length > 0 && lw.length <= 3 && lw.every((w) => CLOSING_WORDS.has(w)) && lw.some((w) => CLOSING_CORE.has(w));
};

/** Rule e: a signature after a closing, on the next line (or the one after a blank line), or on the same line after a comma. */
function signatures(raw: string, m: string): Candidate[] {
  const out: Candidate[] = [];
  const lines = m.split('\n');
  let at = 0;
  // 2: the line before was a closing; 1: a closing, then one blank line; 0: neither
  let pending = 0;
  /** The words of `part` (at `offset` in the text) as a name, if they are one to three capitalized words. */
  const signed = (part: string, offset: number, sameLine: boolean) => {
    const ws = [...part.matchAll(/\S+/g)];
    const bare = (k: number) => (k === ws.length - 1 ? ws[k][0].replace(/[,.!]$/, '') : ws[k][0]);
    if (ws.length < 1 || ws.length > 3 || !ws.every((_, k) => SIGNATURE_WORD.test(bare(k)) && bare(k) !== '')) return;
    if (sameLine && ws.every((_, k) => GROUP_WORDS.has(bare(k).toLowerCase()) || CLOSING_WORDS.has(bare(k).toLowerCase()))) return;
    const last = ws.length - 1;
    out.push(cand(raw, offset + ws[0].index!, offset + ws[last].index! + bare(last).length, 'name'));
  };
  for (const line of lines) {
    const bare = line.trim().replace(/[,!.]$/, '');
    if (pending > 0 && bare !== '') signed(line, at, false);
    const comma = line.indexOf(',');
    // "Thanks, June": a closing, a comma, and the name on the same line
    if (comma !== -1 && isClosing(line.slice(0, comma).trim())) signed(line.slice(comma + 1), at + comma + 1, true);
    pending = isClosing(bare) ? 2 : pending === 2 && bare === '' ? 1 : 0;
    at += line.length + 1;
  }
  return out;
}

/** The short forms of the found companies and multi-word names, as findings that share their full form's placeholder and tick box. */
function shortForms(m: string, owners: Candidate[], v: Vocabulary): Candidate[] {
  const byWord = new Map<string, Set<string>>();
  const owner = new Map<string, Candidate>();
  for (const o of owners) {
    const toks: string[] = o.text.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
    if (toks.length < 2) continue;
    const id = `${o.kind}:${key(o.text)}`;
    for (const w of new Set(o.kind === 'company' ? [toks[0]] : [toks[0], toks[toks.length - 1]])) {
      // only a name word: "Counsel" is not a short form of "Priya Nair General Counsel"
      if (!/^\p{Lu}/u.test(w) || w.length < 2 || SUFFIXES.has(w) || v.knows(w) || (isAllCaps(w) && v.acronym(w))) continue;
      if (!byWord.has(w)) byWord.set(w, new Set());
      byWord.get(w)!.add(id);
      if (!owner.has(id)) owner.set(id, o);
    }
  }
  const groupOf = new Map<Candidate, string>([...owner].map(([id, o]) => [o, id]));
  // A word that belongs to two different found names is left to rule a: a name of its own, ticked. A word that belongs to
  // one found company and to names is the company's ("Globex" beside "Globex Corporation").
  const sure = new Map<string, Candidate>();
  for (const [w, ids] of byWord) {
    const firms = [...ids].filter((id) => id.startsWith('company:'));
    if (ids.size === 1) sure.set(w, owner.get([...ids][0])!);
    else if (firms.length === 1) sure.set(w, owner.get(firms[0])!);
  }
  if (sure.size === 0) return [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...sure.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return [...m.matchAll(re)].map((e) => {
    const o = sure.get(e[0])!;
    return { kind: o.kind, start: e.index!, end: e.index! + e[0].length, text: e[0], suggested: true, labelKey: o.text, group: groupOf.get(o)! };
  });
}

const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ');

function letters(n: number): string {
  let s = '';
  for (let i = n; i >= 0; i = Math.floor(i / 26) - 1) s = String.fromCharCode(65 + (i % 26)) + s;
  return s;
}

const YEAR = /^(?:19|20)\d\d$/;
/** Groups of digits that are all years ("2019-2023"), or a date in a common order ("12-15-2024", "2024.01.15"). */
function readsAsYearsOrDate(t: string): boolean {
  const g = t.split(/[^\d]+/).filter(Boolean);
  if (g.length > 1 && g.every((x) => YEAR.test(x))) return true;
  if (g.length !== 3) return false;
  const [a, b, c] = g;
  const [na, nb, nc] = g.map(Number);
  if (YEAR.test(a)) return b.length <= 2 && c.length <= 2 && nb >= 1 && nb <= 12 && nc >= 1 && nc <= 31;
  if (b.length > 2 || a.length > 2 || !(YEAR.test(c) || c.length === 2)) return false;
  return (na <= 12 && nb <= 31) || (na <= 31 && nb <= 12);
}

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/**
 * Findings in text order, never overlapping. Email beats amount, link, handle, phone, company and name where spans
 * collide. The result is frozen. Nothing is kept between calls: the finder holds no text.
 */
export function findIdentifiers(text: string, vocabulary: Vocabulary): readonly Identifier[] {
  return Object.freeze(findAll(text, vocabulary));
}

function findAll(text: string, v: Vocabulary): Identifier[] {
  // The tool's own placeholders are masked first: nothing below sees them, and "Name A." is no initial.
  const holes = [...text.matchAll(PLACEHOLDER)].map((h): [number, number] => [h.index!, h.index! + h[0].length]);
  let m = text;
  if (holes.length) {
    const parts: string[] = [];
    let at = 0;
    for (const [a, b] of holes) {
      parts.push(text.slice(at, a), MASK.repeat(b - a));
      at = b;
    }
    parts.push(text.slice(at));
    m = parts.join('');
  }
  const regex = (re: RegExp, kind: IdKind, trim = false): Candidate[] =>
    [...m.matchAll(re)].flatMap((h) => {
      const t = trim ? h[0].replace(/[.,;:!?)\]]+$/, '') : h[0];
      return t ? [cand(text, h.index!, h.index! + t.length, kind)] : [];
    });
  const phones = regex(PHONE, 'phone').filter((c) => {
    const digits = c.text.replace(/\D/g, '').length;
    // a date, a run of years or a plain decimal is not a phone number
    return digits >= 7 && digits <= 15 && !/^\d+\.\d+$/.test(c.text) && !readsAsYearsOrDate(c.text);
  });
  const emails = regex(EMAIL, 'email');
  const amounts = regex(AMOUNT, 'amount');
  const bare = regex(BARE_LARGE, 'amount').map((c) => ({ ...c, suggested: false }));
  const links = [...regex(SCHEME_LINK, 'link', true), ...regex(BARE_LINK, 'link', true)];
  const handles = regex(HANDLE, 'handle').filter((c) => /\p{L}/u.test(c.text));
  const toks = tokensOf(m, [...emails, ...links, ...handles], v);
  const places = placesOf(text, m, toks, v);
  const runs = runsOf(m, toks);
  const found = companies(text, m, runs);
  const signed = signatures(text, m);
  // a place is never part of a name's run: the runs for names are split at it
  const nameRuns = runs.flatMap((run) => {
    const parts: Tok[][] = [[]];
    for (const t of run) {
      if (t.place) parts.push([]);
      else parts[parts.length - 1].push(t);
    }
    return parts.filter((p) => p.length > 0);
  });
  const { named, maybe, beside } = names(text, m, nameRuns);
  const labels = speakers(text, m, toks);
  const multi = [...signed, ...named].filter((c) => /\s/.test(c.text));
  // only a name that is not part of something found before it (the run before a company's suffix is not a person) is a full form
  const higher = [...emails, ...amounts, ...links, ...handles, ...phones, ...found];
  const owners = [...found, ...multi.filter((n) => !higher.some((h) => h.start < n.end && n.start < h.end))];
  const shorts = shortForms(m, owners, v);
  const ranked: Candidate[] = [
    ...emails,
    ...amounts,
    ...links,
    ...handles,
    ...phones,
    ...bare,
    ...found,
    ...signed.filter((c) => /\s/.test(c.text)),
    ...named.filter((c) => /\s/.test(c.text)),
    // a short form beats a one-word signature: "Thanks,\nTeodoro" under "Teodoro Valcourt" is the same person
    ...shorts,
    ...signed.filter((c) => !/\s/.test(c.text)),
    ...named.filter((c) => !/\s/.test(c.text)),
    ...maybe,
    ...places,
    ...beside,
    ...labels,
  ];
  // Rule g: a name or company found once is found everywhere the same words appear: a lone word only with the same
  // capitals, longer words whatever their case. One pass per kind of match.
  type Echo = { kind: IdKind; suggested: boolean };
  const exact = new Map<string, Echo>();
  const loose = new Map<string, Echo>();
  for (const c of ranked) {
    if ((c.kind !== 'name' && c.kind !== 'company') || c.group) continue;
    // a lone word, or words offered unticked, only with the same capitals; a ticked name or a company in any case
    const into = (c.kind === 'name' && !/\s/.test(c.text)) || c.suggested === false ? exact : loose;
    if (into.get(c.text)?.suggested) continue;
    into.set(c.text, { kind: c.kind, suggested: c.suggested !== false });
  }
  const echo = (map: Map<string, Echo>, flags: string) => {
    // a very long run (a text of capitalized lines) is found as it stands; matching it again would cost more than it can help
    for (const k of map.keys()) if (k.length > 80) map.delete(k);
    if (map.size === 0) return;
    const lowered = new Map<string, Echo>();
    for (const [k, e] of map) if (!lowered.has(key(k)) || e.suggested) lowered.set(key(k), e);
    const alt = [...map.keys()].sort((x, y) => y.length - x.length).map(escapeRe).join('|');
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}\\p{N}])`, flags);
    for (const e of m.matchAll(re)) {
      const hit = map.get(e[0]) ?? lowered.get(key(e[0])) ?? { kind: 'name' as IdKind, suggested: true };
      // a month or weekday offered beside a name is not offered again where it is a date ("May Okafor" and "May 5")
      if (!hit.suggested && datePart(m, e.index!, e.index! + e[0].length)) continue;
      ranked.push({ ...hit, start: e.index!, end: e.index! + e[0].length, text: e[0] });
    }
  };
  echo(exact, 'gu');
  echo(loose, 'giu');
  const taken = new Uint8Array(text.length);
  const kept: Candidate[] = [];
  for (const c of ranked) {
    let free = true;
    for (let i = c.start; i < c.end && free; i++) if (taken[i]) free = false;
    if (!free) continue;
    taken.fill(1, c.start, c.end);
    kept.push(c);
  }
  kept.sort((a, b) => a.start - b.start);
  // A label the learner's own text already holds ("Company A") is never given to another party.
  const held = new Set(holes.map(([a, b]) => text.slice(a, b)));
  const seen: Record<'company' | 'name', Map<string, string>> = { company: new Map(), name: new Map() };
  const next: Record<'company' | 'name', number> = { company: 0, name: 0 };
  const labelFor = (kind: 'company' | 'name', t: string): string => {
    const labels = seen[kind];
    if (!labels.has(key(t))) {
      let label: string;
      do label = `${kind === 'company' ? 'Company' : 'Name'} ${letters(next[kind]++)}`;
      while (held.has(label));
      labels.set(key(t), label);
    }
    return labels.get(key(t))!;
  };
  return kept.map(({ suggested, labelKey, group, ...c }) => ({
    ...c,
    ...(group ? { group } : {}),
    suggested: suggested !== false,
    placeholder: c.kind === 'company' || c.kind === 'name' ? labelFor(c.kind, labelKey ?? c.text) : `[${c.kind}]`,
  }));
}
