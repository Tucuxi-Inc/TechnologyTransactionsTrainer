// The mentor's reading of a learner's own scenario: the short list the device prepares, the prompt, the device's
// checks on the reply, and the chain the reading sizes. Every provider here is scripted.
import { z } from 'zod';
import { catalogOf } from '@/content/catalog';
import type { Catalog } from '@/content/catalog';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import { loadContent } from '@/content/load';
import { OWN_TEXT_MAX, POINT_CAPS } from '@/content/schema';
import type { Level } from '@/content/schema';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { findIdentifiers, vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import type { Confirmed } from '@/engine/own/confirmed';
import { asConfirmed } from '@/engine/own/own-test-kit';
import { assemble, CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { habitCard, stubCards, stubContent, topicCard } from '@/engine/fixtures/stub-cards';
import PROMPT_BEFORE_TOPICS from '@/engine/fixtures/own-read-before-topics.json';
import { FEEDBACK_HEAD } from '@/engine/generate';
import { criterionFor, orderChain } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { OTHER_SCRIPT_PROBLEM } from '@/engine/script-check';
import { rawTestContent, testContent } from '@/test-content';
import {
  broughtIn, bringsIn, cardIndex, chainFor, deviceTitle, DEVICE_TITLE_EMPTY, INDEX_LINE_MAX, OWN_READ_MIN_WORDS, OWN_RULES,
  OWN_SHORTLIST, OWN_TOPIC_SHORTLIST, ownReadPrompt, ownReadSchema, READ_CARDS_MAX, readFindings, readOwn, REASON_MAX, TOPIC_LINE_MAX,
  topicIndex, wordCount,
  type BroughtIn, type Reading, type ReadReply,
} from './read';

const INDEX_HEAD = 'The habits you may choose from, one per line: its id, then what it is and when to use it.';
/** The index lines a prompt carries: those after the index's head. */
const indexLines = (system: string) => system.split(INDEX_HEAD)[1].trim().split('\n');
const cap = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

const TEXT =
  'Our customer wants to end the services agreement early because the vendor missed two delivery dates. ' +
  'The sales lead asks whether we can let them out without a fee before the quarter closes.';

/** The vocabulary the reply check holds, made as the build makes it, from the bundled cards. */
const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const small = catalogOf(testContent());
/** A reply the device accepts for TEXT on the frozen content. */
const good = (over: Partial<ReadReply> = {}): ReadReply => ({
  thin: false,
  title: 'A customer wants out early',
  restated: 'A customer wants to end its services agreement early after missed delivery dates. The sales lead asks about letting them out without a fee.',
  stated: ['The vendor missed two delivery dates.', 'The sales lead wants an answer before the quarter closes.'],
  counsel: [{ word: 'what', question: 'What does the agreement say about ending early?', why: 'It sets what a fee-free exit gives up.' }],
  audience: 'business colleague',
  sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 2 },
  hypothetical: 'The customer has already found a new vendor.',
  cards: [{ id: 'who-else-is-affected', why: 'Others live with an early exit.' }, { id: 'why-now', why: 'The quarter is pushing the answer.' }],
  ...over,
});
const entry = (reply: unknown): ScriptEntry => ({ purpose: 'read_own', reply });

/** Three hundred stub cards and two built for the test: one sharing the text's rare words, one sharing none. */
function bigCatalog(): Catalog {
  const cards = [
    ...stubCards(300, 7),
    habitCard({ id: 'shares-rare', words: ['quasar', 'nebula', 'sextant', 'obelisk'] }),
    habitCard({ id: 'shares-none', words: ['turnip', 'walrus', 'bonfire', 'trumpet'] }),
  ];
  return catalogOf(stubContent(cards));
}
const RARE_TEXT = 'The quasar and the nebula, the sextant and the obelisk: amber basket candle desert engine falcon garden hammer island jacket.';
/** RARE_TEXT made long enough to be sent, with words too short to be stems. */
/** A test's text, confirmed without the notice: these tests check readOwn's own rules. */
const sent = (t: string): Confirmed => asConfirmed(t);

describe('the first send', () => {
  test('readOwn takes only a Confirmed text (what the notice made), never a plain string (M1)', () => {
    // @ts-expect-error a plain string has not been through the notice, so it cannot be sent
    const plain = () => readOwn(new ScriptedProvider([]), small, 'Our customer wants out of the agreement early.', V);
    expect(typeof plain).toBe('function');
  });
});
const RARE_LONG = `${RARE_TEXT} It is not yet set out, and we do not see how it may end up for us.`;

describe('the short list', () => {
  test('with a few cards the model sees them all; with three hundred it sees twelve, the most relevant to the text, and the prompt is the same size as with thirteen', () => {
    const few = cardIndex(small, TEXT);
    expect(new Set(few.map((e) => e.id))).toEqual(new Set(testContent().teachable().map((c) => c.id)));
    expect(indexLines(ownReadPrompt(TEXT, few).system)).toHaveLength(few.length);

    const big = bigCatalog();
    const list = cardIndex(big, RARE_TEXT);
    expect(list).toHaveLength(OWN_SHORTLIST);
    expect(list[0].id).toBe('shares-rare');
    expect(list.map((e) => e.id)).not.toContain('shares-none');
    for (const e of list) expect(e.line.length).toBeLessThanOrEqual(INDEX_LINE_MAX);
    const summary = big.summary('shares-rare')!;
    expect(list[0].line).toBe(`${summary.one_line} Use when: ${summary.when_to_use}`);


    // The prompt's size does not grow with the catalog: thirteen cards that fit the text, alone or among 287 more.
    const near = Array.from({ length: 13 }, (_, i) => habitCard({ id: `near-${String(i).padStart(2, '0')}`, words: ['quasar', 'nebula', 'sextant', 'obelisk'] }));
    const thirteen = catalogOf(stubContent(near));
    const many = catalogOf(stubContent([...near, ...stubCards(287, 7)]));
    const NEAR_TEXT = 'The quasar and the nebula, the sextant and the obelisk.';
    const [a, b] = [ownReadPrompt(NEAR_TEXT, cardIndex(many, NEAR_TEXT)), ownReadPrompt(NEAR_TEXT, cardIndex(thirteen, NEAR_TEXT))];
    expect(indexLines(a.system)).toHaveLength(OWN_SHORTLIST);
    expect(indexLines(b.system)).toHaveLength(OWN_SHORTLIST);
    expect(a.system.length).toBe(b.system.length);
    for (const p of [a, b]) expect(p.system.length).toBeLessThanOrEqual(cap('role') + cap('card') + 2);
  });

  test('on the bundled set the prompt holds exactly twelve index lines and fits its slots with the longest text', () => {
    const catalog = catalogOf(loadContent(wholeSetRaw()));
    expect(catalog.teachable().length).toBeGreaterThan(OWN_SHORTLIST);
    const text = 'a quiet deal with a vendor on data and a renewal date '.repeat(60).slice(0, OWN_TEXT_MAX);
    expect(text).toHaveLength(OWN_TEXT_MAX);
    const p = ownReadPrompt(text, cardIndex(catalog, text));
    expect(indexLines(p.system)).toHaveLength(OWN_SHORTLIST);
    expect(p.user).toContain(text);
  });

  test('building the short list and the prompt loads no card', () => {
    const { catalog, fetched } = catalogFromRaw(rawTestContent());
    const load = vi.spyOn(catalog, 'load');
    ownReadPrompt(TEXT, cardIndex(catalog, TEXT));
    expect(load).not.toHaveBeenCalled();
    expect(fetched).toEqual([]);
  });

  test('index lines that would overfill the card slot are cut, never dropped', () => {
    const long = Array.from({ length: OWN_SHORTLIST }, (_, i) => ({ id: `card-${'x'.repeat(90)}-${i}`, line: 'y'.repeat(INDEX_LINE_MAX) }));
    // Twelve such lines run past the card slot as they are.
    expect(long.reduce((n, e) => n + e.id.length + e.line.length + 5, 0)).toBeGreaterThan(cap('card'));
    const lines = indexLines(ownReadPrompt(TEXT, long).system);
    expect(lines).toHaveLength(OWN_SHORTLIST);
    lines.forEach((line, i) => expect(line.startsWith(`- ${long[i].id}: y`)).toBe(true));
  });
});

describe('the prompt', () => {
  test('the prompt carries the own-scenario rules and the text, and fits its slots at three thousand characters', () => {
    const text = `${TEXT} `.repeat(20).slice(0, OWN_TEXT_MAX);
    expect(text).toHaveLength(3000);
    const p = ownReadPrompt(text, cardIndex(small, text));
    expect(p.system).toContain(OWN_RULES);
    expect(p.user).toContain(text);
    for (const rule of ['Never invent a fact about the matter', 'Never state a legal conclusion about the matter', 'never whether it is right on the law', "only the habit card's own reasoning"]) {
      expect(OWN_RULES).toContain(rule);
    }
  });
});

describe('a letter from another script in the reading', () => {
  test('a restatement with one is asked for again once, told why, as "another script"; the clean reply is the reading', async () => {
    const glued = good({ restated: `A customer wants to end its services agreement early after missed delivery dates逾期. The sales lead asks about a fee.` });
    const p = new ScriptedProvider([entry(glued), entry(good())]);
    const why: string[] = [];
    (p as Provider).onReask = (w) => void why.push(w);
    const r = await readOwn(p, small, sent(TEXT), V);
    expect(r).toEqual({ ok: true, value: { ...good(), thin: false, topic: null } });
    expect(p.calls).toHaveLength(2);
    expect(why).toEqual(['another script']);
    expect(p.calls[1].user).toContain(OTHER_SCRIPT_PROBLEM);
    expect(readFindings(glued, TEXT, new Set(['who-else-is-affected']), V).map((f) => f.says)).toEqual([OTHER_SCRIPT_PROBLEM]);
  });

  test('a run the learner wrote passes; a title with a run the learner did not write is replaced by the device\'s', async () => {
    const typed = `${TEXT} Their counsel is 東京精密.`;
    const quoting = good({ stated: [...good().stated, 'Their counsel is 東京精密.'], title: 'A customer wants out early 早く' });
    const p = new ScriptedProvider([entry(quoting)]);
    const r = await readOwn(p, small, sent(typed), V);
    expect(p.calls).toHaveLength(1);
    expect(r.ok && !r.value.thin && r.value.stated).toContain('Their counsel is 東京精密.');
    expect(r.ok && !r.value.thin && r.value.title).toBe(deviceTitle(quoting.restated));
  });
});

describe('reading', () => {
  test('a good reply is the reading, tidied, its cards teachable and listed', async () => {
    const p = new ScriptedProvider([entry(good({ restated: `  ${good().restated.replace(' ', '   ')}  ` }))]);
    const r = await readOwn(p, small, sent(TEXT), V);
    // A reply that leaves the topic out names none.
    expect(r).toEqual({ ok: true, value: { ...good(), thin: false, topic: null } });
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].purpose).toBe('read_own');
    expect(p.calls[0].user).toContain(TEXT);
  });

  test('a card id that was not in the index is refused and asked for again, twice at most', async () => {
    const big = bigCatalog();
    const listed = new Set(cardIndex(big, RARE_LONG).map((e) => e.id));
    const outside = big.teachable().find((c) => !listed.has(c.id))!.id;
    const bad = good({ cards: [{ id: outside, why: 'It fits.' }], restated: 'The quasar and the nebula.', stated: ['The sextant.'], title: 'The obelisk', hypothetical: 'No quasar.' });
    const never = new ScriptedProvider([entry(bad), entry(bad), entry(bad), entry(bad)]);
    const r = await readOwn(never, big, sent(RARE_LONG), V);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBe('unusable');
    expect(never.calls).toHaveLength(1 + MAX_REASKS);

    const once = new ScriptedProvider([entry(bad), entry({ ...bad, cards: [{ id: 'shares-rare', why: 'It fits.' }] })]);
    const ok = await readOwn(once, big, sent(RARE_LONG), V);
    expect(ok.ok && !ok.value.thin && ok.value.cards.map((c) => c.id)).toEqual(['shares-rare']);
    expect(once.calls).toHaveLength(2);
  });

  test('a reply naming no teachable card ends as unusable', async () => {
    const none = good({ cards: [] });
    const p = new ScriptedProvider([entry(none), entry(none), entry(none), entry(good())]);
    const r = await readOwn(p, small, sent(TEXT), V);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBe('unusable');
    expect(p.calls).toHaveLength(1 + MAX_REASKS);
    // Each ask after the first says what was wrong, naming the field.
    for (const c of p.calls.slice(1)) {
      expect(c.user).toContain(FEEDBACK_HEAD);
      expect(c.user).toContain('"cards": names no habit from the list');
    }
  });

  test('a reading that brings in a name, a number or a date the text does not give is asked for again, told which field, quoting none of it', async () => {
    const NAME = 'uses a name the text does not give, or starts a sentence with a word that reads as one; use only the names in the text, and start sentences with ordinary words';
    const FIGURE = 'names a number or date that the text does not give; use only what the text says';
    const cases: [Partial<ReadReply>, string, string, string][] = [
      [{ restated: `${good().restated} Dana at Northwind wants it settled.` }, '"restated"', 'Northwind', NAME],
      [{ stated: ['The vendor missed 3 delivery dates.'] }, '"stated", item 1', '3', FIGURE],
      [{ cards: [{ id: 'who-else-is-affected', why: 'It must close by Friday.' }] }, '"cards", item 1', 'Friday', FIGURE],
    ];
    for (const [over, path, word, line] of cases) {
      const p = new ScriptedProvider([entry(good(over)), entry(good())]);
      const r = await readOwn(p, small, sent(TEXT), V);
      expect(r.ok).toBe(true);
      expect(p.calls).toHaveLength(2);
      const feedback = p.calls[1].user.split(FEEDBACK_HEAD)[1];
      expect(feedback).toContain(`${path}: ${line}`);
      expect(feedback).not.toContain(word);
      expect(feedback).not.toContain('person, company, product');
    }
  });

  test('what the text gives may be restated: its names in any case, a word at the start of a sentence, an acronym, its numbers', () => {
    const text = 'acme wants the 2025 renewal moved. our CFO asked on monday.';
    expect(bringsIn('Acme wants its 2025 renewal moved, and the CFO asked on Monday.', text, V)).toBe(false);
    expect(bringsIn('Renewals matter here. The Agreement says little.', text, V)).toBe(false);
    expect(bringsIn('The NDA is silent.', text, V)).toBe(false);
    expect(bringsIn('Acme wants it by 2026.', text, V)).toBe(true);
    expect(bringsIn('Acme and Northwind disagree.', text, V)).toBe(true);
    expect(bringsIn('Tuesday is the date.', text, V)).toBe(true);
  });

  test('an empty restatement, no stated fact or no counsel question is asked for again; a thin reply is taken as thin', async () => {
    for (const over of [{ restated: '   ' }, { stated: [] }, { counsel: [] }, { hypothetical: '' }] as Partial<ReadReply>[]) {
      const p = new ScriptedProvider([entry(good(over)), entry(good())]);
      expect((await readOwn(p, small, sent(TEXT), V)).ok).toBe(true);
      expect(p.calls).toHaveLength(2);
    }
    const thin = new ScriptedProvider([entry({ ...good({ title: '', restated: '', stated: [], counsel: [], hypothetical: '', cards: [] }), thin: true })]);
    expect(await readOwn(thin, small, sent(TEXT), V)).toEqual({ ok: true, value: { thin: true } });
    expect(thin.calls).toHaveLength(1);
  });

  test('a counsel item that is not exactly one question is asked for again, naming the item', async () => {
    for (const question of ['What does the agreement say about ending early? And who signs?', 'The agreement on ending early.']) {
      const over = { counsel: [good().counsel[0], { word: 'what' as const, question, why: 'It sets the exit.' }] };
      const p = new ScriptedProvider([entry(good(over)), entry(good())]);
      expect((await readOwn(p, small, sent(TEXT), V)).ok).toBe(true);
      expect(p.calls).toHaveLength(2);
      const feedback = p.calls[1].user.split(FEEDBACK_HEAD)[1];
      expect(feedback).toContain('"counsel", item 2: is not exactly one question');
      expect(feedback).not.toContain('"counsel", item 1');
    }
  });

  test('"wrong" or "incorrect" in what the learner reads is asked for again, unless the learner\'s text uses the word', async () => {
    const cases: [Partial<ReadReply>, string][] = [
      [{ restated: `${good().restated} The vendor got it wrong.` }, '"restated"'],
      [{ stated: ['The delivery dates were incorrect.'] }, '"stated", item 1'],
      [{ hypothetical: 'The invoice was wrong.' }, '"hypothetical"'],
      [{ counsel: [{ word: 'what', question: 'What went wrong?', why: 'It sets the exit.' }] }, '"counsel", item 1'],
    ];
    for (const [over, path] of cases) {
      const p = new ScriptedProvider([entry(good(over)), entry(good())]);
      expect((await readOwn(p, small, sent(TEXT), V)).ok).toBe(true);
      expect(p.calls).toHaveLength(2);
      expect(p.calls[1].user.split(FEEDBACK_HEAD)[1]).toContain(`${path}: uses a word the mentor never says: wrong or incorrect`);
      // The learner's own word may be restated.
      const own = new ScriptedProvider([entry(good(over))]);
      expect((await readOwn(own, small, sent(`${TEXT} The sales lead thinks the vendor got the dates wrong.`), V)).ok).toBe(true);
      expect(own.calls).toHaveLength(1);
    }
  });

  test('a cancelled reading is cancelled, with no further ask', async () => {
    const ctrl = new AbortController();
    const p = new ScriptedProvider([entry({ hang: true })]);
    const pending = readOwn(p, small, sent(TEXT), V, ctrl.signal);
    ctrl.abort();
    expect(await pending).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(p.calls).toHaveLength(1);
  });
});

// Three situations a real local model read (gemma4:12b-mlx), each as the on-device check left it.
const LONG =
  'Our reseller, Company A, has asked to terminate the distribution agreement early and wants [amount] of prepaid license fees returned. ' +
  'Their general counsel, Name A, wrote on Tuesday that our product failed two of the acceptance tests in the pilot at Name B, and that under section 9 they can walk away. ' +
  'Our head of sales, Name C, says the tests were run on an old build and that Name D is really leaving because a competitor offered them a better margin. ' +
  'The agreement has a 12 month minimum term with eight months left, a cap on our liability at fees paid, and no clear definition of acceptance. ' +
  'Name E wants me to send a strong letter today refusing any refund. Our CFO wants the cash kept but does not want a public dispute because we are raising a round in March. ' +
  'I have not yet seen the test reports.';
const THIN = 'A customer wants to change the contract. Not sure what to do. They seem annoyed.';
/** The reply the device accepted for LONG, with its cards from the frozen content. */
const longReply = (over: Partial<ReadReply> = {}): ReadReply => ({
  thin: false,
  title: 'Termination of Distribution Agreement with Company A',
  restated:
    'Company A wants to end their distribution agreement early and get a refund on prepaid fees. Their counsel claims the product failed acceptance tests. ' +
    "Sales leadership argues the tests were outdated and the move is due to a competitor's margin. The agreement has a minimum term, a liability cap, and lacks an acceptance definition.",
  stated: [
    'Company A wants to terminate the distribution agreement early.',
    'Company A wants a refund of [amount] of prepaid license fees.',
    'Name A claims the product failed two acceptance tests at Name B.',
    'Name A claims termination is permitted under section 9.',
    'Name C says the tests were run on an old build.',
    'Name C says Name D is leaving because a competitor offered a better margin.',
    'The agreement has a 12-month minimum term with eight months remaining.',
    'The agreement has a cap on liability at fees paid.',
  ],
  counsel: [
    { word: 'how', question: "How is 'acceptance' defined in the agreement?", why: 'The text notes there is no clear definition, which impacts the validity of the failure claim.' },
    { word: 'what', question: 'What do the specific test reports from Name B show?', why: "I have not yet seen the reports which are central to the counterparty's claim." },
    { word: 'how', question: 'How does the 12-month minimum term interact with section 9?', why: 'It is unclear if section 9 allows for early termination regardless of the remaining eight months.' },
    { word: 'why', question: 'Why does the CFO want to avoid a public dispute?', why: 'This relates to the timing of the funding round in March and how a dispute might affect it.' },
  ],
  audience: 'supervising lawyer',
  sizing: { stakes: 3, complexity: 2, reversibility: 2, time: 3 },
  hypothetical: "If the agreement included a specific definition of acceptance, the validity of Name A's claim would be clearer.",
  cards: [{ id: 'who-else-is-affected', why: 'There are conflicting instructions from Sales, the CFO, and Name E regarding the strength of the response.' }],
  ...over,
});
const teachable = new Set(testContent().teachable().map((c) => c.id));
const findings = (r: ReadReply, text: string, vocab: Vocabulary = V, ids: ReadonlySet<string> = teachable) => readFindings(r, text, ids, vocab);
const LONG_TITLE = 'Company A wants to end their distribution agreement early and get a refund';

describe('the title', () => {
  test('a title the device would refuse is never a reason to ask again: the reading carries the device-made title', async () => {
    const titles: [string, string][] = [
      ['Globex Early Termination and Refund Request', LONG],
      ['Northwind Request for Contract Amendment', THIN],
      ['Contract Change Request for Orbis', THIN],
    ];
    for (const [title, text] of titles) {
      // Each is refused by the device's own checks on its text, and on LONG...
      expect(bringsIn(title, text, V)).toBe(true);
      expect(bringsIn(title, LONG, V)).toBe(true);
      // ...and yet no finding is made of it.
      expect(findings(longReply({ title }), LONG)).toEqual([]);
      const p = new ScriptedProvider([entry(longReply({ title })), entry(longReply())]);
      const r = await readOwn(p, small, sent(LONG), V);
      expect(p.calls).toHaveLength(1);
      expect(r.ok && !r.value.thin && r.value.title).toBe(LONG_TITLE);
    }
  });

  test("a title built from the text's own words is kept as written", async () => {
    for (const title of ['Distribution Agreement with Company A', 'Prepaid License Fees and the Acceptance Tests']) {
      const p = new ScriptedProvider([entry(longReply({ title }))]);
      const r = await readOwn(p, small, sent(LONG), V);
      expect(r.ok && !r.value.thin && r.value.title).toBe(title);
    }
  });

  test('an empty, overlong or banned title is replaced the same way', async () => {
    const max = Number(/"title": "<at most (\d+) characters>"/.exec(ownReadPrompt(LONG, cardIndex(small, LONG)).system)![1]);
    const cases: [string, string][] = [['', LONG_TITLE], ['x'.repeat(max + 1), LONG_TITLE], ['x'.repeat(max), 'x'.repeat(max)], ['A wrong turn on the agreement', LONG_TITLE]];
    for (const [title, kept] of cases) {
      const p = new ScriptedProvider([entry(longReply({ title }))]);
      const r = await readOwn(p, small, sent(LONG), V);
      expect(p.calls).toHaveLength(1);
      expect(r.ok && !r.value.thin && r.value.title).toBe(kept);
    }
  });

  test("the device's title is the first sentence, cut at a word to eighty characters, with no full stop", () => {
    expect(deviceTitle('A customer wants out. It is late.')).toBe('A customer wants out');
    expect(deviceTitle('The U.S. office of Company A wants out. It is late.')).toBe('The U.S. office of Company A wants out');
    expect(deviceTitle(`${'word '.repeat(30)}end.`)).toBe('word '.repeat(16).trim());
    expect(deviceTitle(longReply().restated)).toBe(LONG_TITLE);
    // A cut that lands after a word that only leads into the next one drops it, and so does a closing mark.
    expect(deviceTitle(`${'word '.repeat(15)}of the thing and more.`)).toBe('word '.repeat(15).trim());
    for (const lead of ['of', 'on', 'to', 'the', 'a', 'an', 'for', 'with', 'and', 'or', 'in', 'at', 'by', 'from']) {
      expect([lead, deviceTitle(`${'word '.repeat(15)}${lead} ${'x'.repeat(30)}.`)]).toEqual([lead, 'word '.repeat(15).trim()]);
    }
    expect(deviceTitle('Can the customer leave early?')).toBe('Can the customer leave early');
    expect(deviceTitle('A customer wants out, and:')).toBe('A customer wants out');
    expect(deviceTitle('Is it late; or is it on time!')).toBe('Is it late; or is it on time');
    expect(deviceTitle('The customer wants out of the')).toBe('The customer wants out');
    expect(deviceTitle('The customer wants an answer.')).toBe('The customer wants an answer');
    expect(LONG_TITLE.length).toBeLessThanOrEqual(80);
  });

  test("the device's title never ends in a dash, a quote mark, a bracket or an ellipsis, and is never empty", () => {
    const rows: [string, string][] = [
      ['A customer wants out -', 'A customer wants out'],
      ['A customer wants out — and', 'A customer wants out'],
      ['A customer wants out –', 'A customer wants out'],
      // a closing quote is kept when the title holds its opening one (fix round 4); an unbalanced one is stripped
      ['The customer said "out"', 'The customer said "out"'],
      ["The customer wants 'out'.", "The customer wants 'out'"],
      ['The customer wants “out”.', 'The customer wants “out”'],
      ['The customer wants out”', 'The customer wants out'],
      ['The customer wants out"', 'The customer wants out'],
      ["The customer's team wants out'", "The customer's team wants out"],
      ['The customer wants out “', 'The customer wants out'],
      ['The customer wants out (', 'The customer wants out'],
      ['The customer wants out (now)', 'The customer wants out (now'],
      ['The customer wants out [', 'The customer wants out'],
      ['The customer wants out]', 'The customer wants out'],
      // a placeholder's closing bracket is kept
      ['The fee is [amount].', 'The fee is [amount]'],
      ['Write to [email]', 'Write to [email]'],
      ['The fee is [amount]]', 'The fee is [amount]'],
      ['The customer wants out…', 'The customer wants out'],
      ['The customer wants out...', 'The customer wants out'],
      ['The customer wants out of the…', 'The customer wants out'],
    ];
    for (const [restated, title] of rows) expect([restated, deviceTitle(restated)]).toEqual([restated, title]);
    // When nothing is left, the plain fallback.
    for (const restated of ['And.', 'And', '', '   ', '…', '"—"', 'Of the. It is late.']) {
      expect([restated, deviceTitle(restated)]).toEqual([restated, DEVICE_TITLE_EMPTY]);
    }
    expect(DEVICE_TITLE_EMPTY).toBe('Your own scenario');
  });
});

describe('the hypothetical', () => {
  const two = `Company A and Company B disagree about a late delivery, and Name A, who runs the account, asks whether Company A can leave early. ${TEXT}`;
  test('it may name a place or a law, a number or a date; it may not use a placeholder the text does not hold', async () => {
    for (const hypothetical of [
      'If the agreement were governed by California law, the answer might change.',
      'If the vendor were based in Ontario, the answer might change.',
      'If the missed dates were 5 instead of two, the answer might change.',
    ]) {
      expect([hypothetical, findings(good({ hypothetical }), TEXT)]).toEqual([hypothetical, []]);
    }
    expect(wordCount(two)).toBeGreaterThanOrEqual(OWN_READ_MIN_WORDS);
    expect(findings(good({ hypothetical: 'If Company B joined the deal, the answer might change.' }), two)).toEqual([]);
    const bad = good({ hypothetical: 'If Company C joined the deal, the answer might change.' });
    expect(findings(bad, two).map((f) => f.path)).toEqual(['"hypothetical"']);
    const p = new ScriptedProvider([entry(bad), entry(good())]);
    expect((await readOwn(p, small, sent(two), V)).ok).toBe(true);
    expect(p.calls).toHaveLength(2);
    const feedback = p.calls[1].user.split(FEEDBACK_HEAD)[1];
    expect(feedback).toContain('"hypothetical": uses a placeholder the text does not hold; use only the placeholders in the text');
    expect(feedback).not.toContain('Company C');
  });
});

describe('only the cards kept are checked', () => {
  test('a seventh card whose why names an invented party is accepted and is not in the reading', async () => {
    const whole = catalogOf(loadContent(wholeSetRaw()));
    const many = cardIndex(whole, TEXT).map((e) => e.id);
    expect(many.length).toBeGreaterThan(READ_CARDS_MAX);
    const cards = many.slice(0, READ_CARDS_MAX + 1).map((id) => ({ id, why: 'It fits this situation.' }));
    cards[READ_CARDS_MAX] = { id: many[READ_CARDS_MAX], why: 'Northwind lives with it.' };
    const ok = new Set(whole.teachable().map((c) => c.id));
    expect(findings(good({ cards }), TEXT, V, ok)).toEqual([]);
    // Within the six, the same why is refused.
    const inside = cards.map((c, i) => (i === 0 ? { ...c, why: 'Northwind lives with it.' } : c));
    expect(findings(good({ cards: inside }), TEXT, V, ok).map((f) => f.path)).toEqual(['"cards", item 1']);
    const p = new ScriptedProvider([entry(good({ cards }))]);
    const r = await readOwn(p, whole, sent(TEXT), V);
    expect(p.calls).toHaveLength(1);
    expect(r.ok && !r.value.thin && r.value.cards.map((c) => c.id)).toEqual(many.slice(0, READ_CARDS_MAX));
  });
});

describe('numbers', () => {
  test('a number the text gives in digits in another grouping, or in words, is given', () => {
    const rows: [string, string, boolean][] = [
      ['They have 30 days to answer.', 'They have thirty days to answer.', false],
      ['They have thirty days to answer.', 'They have 30 days to answer.', false],
      ['The vendor missed 2 dates.', 'The vendor missed two dates.', false],
      ['The vendor missed two dates.', 'The vendor missed 2 dates.', false],
      ['The fee is 1,500 a month.', 'The fee is 1500 a month.', false],
      ['The fee is 1500 a month.', 'The fee is 1,500 a month.', false],
      ['It runs 45 days.', 'It runs forty-five days.', false],
      ['It covers 250 seats.', 'It covers two hundred and fifty seats.', false],
      ['It costs 3000 a year.', 'It costs three thousand a year.', false],
      ['They have 31 days to answer.', 'They have thirty days to answer.', true],
      ['The fee is 1,600 a month.', 'The fee is 1500 a month.', true],
      ['The vendor missed 3 dates.', 'The vendor missed two dates.', true],
    ];
    for (const [value, text, brings] of rows) expect([value, bringsIn(value, text, V)]).toEqual([value, brings]);
  });
});

describe('an invented party', () => {
  test('a capitalized opener the text does not hold and the vocabulary does not know is refused, with its own line', async () => {
    const cases: [Partial<ReadReply>, string, string][] = [
      [{ stated: ['Northwind missed two delivery dates.'] }, '"stated", item 1', 'Northwind'],
      [{ restated: 'Globex wants out early.' }, '"restated"', 'Globex'],
      [{ stated: ['The vendor missed two delivery dates, says Northwind.'] }, '"stated", item 1', 'Northwind'],
    ];
    for (const [over, path, word] of cases) {
      const p = new ScriptedProvider([entry(good(over)), entry(good())]);
      expect((await readOwn(p, small, sent(TEXT), V)).ok).toBe(true);
      expect(p.calls).toHaveLength(2);
      const feedback = p.calls[1].user.split(FEEDBACK_HEAD)[1];
      expect(feedback).toContain(
        `${path}: uses a name the text does not give, or starts a sentence with a word that reads as one; use only the names in the text, and start sentences with ordinary words`,
      );
      expect(feedback).not.toContain(word);
    }
  });

  test('ordinary openers are accepted, at a sentence start and in the middle of one', () => {
    for (const opener of ['Determining', 'Suppose', 'Ensuring', 'Imagine', 'Assuming', 'Moreover', 'Finally', 'Potential', 'Annual']) {
      expect([opener, bringsIn(`${opener} the dates is the first step.`, LONG, V)]).toEqual([opener, false]);
      expect([opener, findings(longReply({ restated: `The text is short. ${opener} the dates is the first step.` }), LONG)]).toEqual([opener, []]);
    }
    // In the middle of a sentence, Title Case ordinary words are not a name either.
    expect(bringsIn('The Annual Renewal Fee is due.', LONG, V)).toBe(false);
    expect(findings(good({ counsel: [{ word: 'what', question: 'What Early Termination Rights does the agreement give?', why: 'It sets the exit.' }] }), TEXT)).toEqual([]);
    // What the text holds is accepted in any case; a known acronym too.
    expect(bringsIn('Northwind wants out.', 'northwind wants out of the deal early. We should look at the date.', V)).toBe(false);
    expect(bringsIn('The NDA is silent.', LONG, V)).toBe(false);
  });

  test('an invented name is refused where it opens a sentence and where it does not; "Alliance Freight" is let through, the stated limit', () => {
    expect(bringsIn('Northwind missed two delivery dates.', TEXT, V)).toBe(true);
    expect(bringsIn('Globex wants out early.', TEXT, V)).toBe(true);
    expect(bringsIn('The vendor, Northwind, missed two delivery dates.', TEXT, V)).toBe(true);
    expect(bringsIn('The vendor, Globex, missed two delivery dates.', TEXT, V)).toBe(true);
    // "alliance" and "freight" are words the cards write in lower case, so the vocabulary knows them: an invented
    // company named from ordinary words is not told from an ordinary phrase. A limit of the approach, not a feature.
    expect(V.knows('Alliance')).toBe(true);
    expect(V.knows('Freight')).toBe(true);
    expect(bringsIn('Alliance Freight missed the date.', TEXT, V)).toBe(false);
  });

  test('a vocabulary that does not know the word makes the same sentence a name', () => {
    const none = vocabularyOf({ words: [], acronyms: [] });
    expect(bringsIn('Annual renewals matter. Potential delays matter.', LONG, none)).toBe(true);
    expect(bringsIn('Annual renewals matter. Potential delays matter.', LONG, V)).toBe(false);
  });

  test('a placeholder the text does not hold exactly is refused, with its own line', async () => {
    const text = `Company B wants its fees back after a missed launch, and Name A, who runs the account, asks whether we can say no. ${TEXT}`;
    expect(wordCount(text)).toBeGreaterThanOrEqual(OWN_READ_MIN_WORDS);
    const bad = good({ restated: `${good().restated} Company C's lawyer, Name D, is involved.` });
    const p = new ScriptedProvider([entry(bad), entry(good())]);
    expect((await readOwn(p, small, sent(text), V)).ok).toBe(true);
    expect(p.calls).toHaveLength(2);
    const feedback = p.calls[1].user.split(FEEDBACK_HEAD)[1];
    expect(feedback).toContain('"restated": uses a placeholder the text does not hold; use only the placeholders in the text');
    expect(feedback).not.toContain('Company C');
    expect(feedback).not.toContain('Name D');
    // Those the text holds, exactly, may be used.
    expect(bringsIn("Company B's lawyer and Name A disagree.", text, V)).toBe(false);
    expect(bringsIn('Name AB disagrees.', text, V)).toBe(true);
    expect(bringsIn('The [email] is missing.', text, V)).toBe(true);
    expect(bringsIn('Company A wants [amount] back.', LONG, V)).toBe(false);
  });

  test('the counsel questions and why each matters, why each card fits, and the hypothetical are checked the same way', async () => {
    const cases: [Partial<ReadReply>, string][] = [
      [{ counsel: [{ word: 'who', question: 'Who at Globex signs?', why: 'It sets who can agree.' }] }, '"counsel", item 1'],
      [{ counsel: [{ word: 'what', question: 'What does the agreement say?', why: 'The answer from Northwind matters.' }] }, '"counsel", item 1'],
      [{ cards: [{ id: 'who-else-is-affected', why: 'Northwind lives with it.' }] }, '"cards", item 1'],
      [{ counsel: [{ word: 'what', question: 'What did Company C agree?', why: 'It sets the exit.' }] }, '"counsel", item 1'],
    ];
    for (const [over, path] of cases) {
      const p = new ScriptedProvider([entry(good(over)), entry(good())]);
      expect((await readOwn(p, small, sent(TEXT), V)).ok).toBe(true);
      expect(p.calls).toHaveLength(2);
      expect(p.calls[1].user.split(FEEDBACK_HEAD)[1]).toContain(`${path}: `);
    }
    // The hypothetical may change a number or a date, since it changes one fact.
    expect(findings(good({ hypothetical: 'The vendor missed 3 delivery dates by Friday.' }), TEXT)).toEqual([]);
    expect(findings(good({ counsel: [{ word: 'what', question: 'What does the agreement say?', why: 'It sets the exit.' }, { word: 'who', question: 'Who signs?', why: 'It says who agrees.' }] }), TEXT)).toEqual([]);
    // A counsel question may not.
    expect(findings(good({ counsel: [{ word: 'when', question: 'When is Friday a problem?', why: 'It sets the pace.' }] }), TEXT).map((f) => f.path)).toEqual(['"counsel", item 1']);
  });

  test('the reading the real model had accepted is still accepted', () => {
    expect(findings(longReply(), LONG)).toEqual([]);
    expect(findings(longReply({ restated: `${longReply().restated} Internal stakeholders have conflicting goals.` }), LONG)).toEqual([]);
  });

});

describe("the reply check is the on-device finder", () => {
  /** A text that names Dana Okafor (and her possessive), Company A and nothing else. */
  const NAMED = "Dana Okafor at Company A wants the services agreement ended early. Dana's team says the vendor missed two delivery dates.";

  test('what the finder would not suggest is accepted though the text does not hold it', () => {
    // Plural and mixed-case acronyms, a hyphenated word judged by its parts, and the nine openers.
    const rows = [
      'Both NDAs are silent on this.', 'The SOWs differ.', 'It is a SaaS agreement.', 'Third-party consent is needed.',
      ...['Determining', 'Suppose', 'Ensuring', 'Imagine', 'Assuming', 'Moreover', 'Finally', 'Potential', 'Annual'].map((o) => `${o} the dates is the first step.`),
    ];
    for (const value of rows) expect([value, broughtIn(value, TEXT, V)]).toEqual([value, null]);
  });

  test('a name, of any length, at a sentence start or in the middle, in any case, is refused when the text does not hold it', () => {
    const rows: [string, BroughtIn][] = [
      ['Ann asked for a refund.', 'name'],
      ['Lee wants out.', 'name'],
      ['Northwind missed two delivery dates.', 'name'],
      ['The vendor, Northwind, missed two delivery dates.', 'name'],
      ['Globex wants out early.', 'name'],
      ['The vendor, Globex, missed two delivery dates.', 'name'],
      ['GLOBEX wants out early.', 'name'],
      ['Dana Smith wants out early.', 'name'],
    ];
    for (const [value, kind] of rows) expect([value, broughtIn(value, NAMED, V)]).toEqual([value, kind]);
  });

  test('an email address, link, phone number or handle the text does not hold is refused as a contact, with its own line; the hypothetical may give one', async () => {
    const rows: [string, BroughtIn][] = [
      ['Write to dana@globex.example.', 'contact'],
      ['See globex.example for the terms.', 'contact'],
      ['Ask @dana_k about it.', 'contact'],
    ];
    for (const [value, kind] of rows) expect([value, broughtIn(value, NAMED, V)]).toEqual([value, kind]);
    // A phone number is a number first: the number rule refuses it, and without that rule the contact rule does.
    expect(broughtIn('Call 555-123-4567 about it.', NAMED, V)).toBe('number');
    expect(broughtIn('Call 555-123-4567 about it.', NAMED, V, { numbers: false })).toBe('contact');
    // Held by the text (in any case), it may be restated.
    expect(broughtIn('Write to Dana@Globex.example.', `${NAMED} Write to dana@globex.example about it.`, V)).toBeNull();
    expect(findings(good({ hypothetical: 'If the vendor wrote to dana@globex.example, the answer might change.' }), TEXT)).toEqual([]);
    const p = new ScriptedProvider([entry(good({ stated: ['Write to dana@globex.example.'] })), entry(good())]);
    expect((await readOwn(p, small, sent(TEXT), V)).ok).toBe(true);
    expect(p.calls).toHaveLength(2);
    const feedback = p.calls[1].user.split(FEEDBACK_HEAD)[1];
    expect(feedback).toContain('"stated", item 1: gives an email address, link, phone number or handle that the text does not give; use only what the text says');
    expect(feedback).not.toContain('dana@globex.example');
  });

  test('a placeholder the text does not hold is refused, [handle] among them; one it holds is accepted', () => {
    expect(broughtIn('Ask [handle] about it.', NAMED, V)).toBe('placeholder');
    expect(broughtIn('Ask [handle] about it.', `${NAMED} Ask [handle] first.`, V)).toBeNull();
    expect(broughtIn('Company A wants out early.', NAMED, V)).toBeNull();
    expect(broughtIn('Company B wants out early.', NAMED, V)).toBe('placeholder');
  });

  test('a name the text holds is accepted: in another case, as a possessive, or a surname alone where the text gives the full name', () => {
    for (const value of ['DANA OKAFOR wants out early.', 'dana okafor wants out early.', "Okafor's team wants out early.", 'Dana wants out early.', 'Okafor wants out early.']) {
      expect([value, broughtIn(value, NAMED, V)]).toEqual([value, null]);
    }
    expect(broughtIn('Northwind wants out.', 'northwind wants out of the deal early. We should look at the date.', V)).toBeNull();
  });

  test('a word the finder only offers unticked is never a reason to refuse', () => {
    // "Mark" beside a name is offered unticked on the paste screen; the name beside it is the text's.
    expect(findIdentifiers('Mark Okafor signed it.', V).map((i) => [i.text, i.suggested])).toEqual([['Mark', false], ['Okafor', true]]);
    expect(broughtIn('Mark Okafor signed it.', NAMED, V)).toBeNull();
    expect(findIdentifiers('The Annual Renewal Fee is due.', V).map((i) => [i.text, i.suggested])).toEqual([['Annual', false]]);
    expect(broughtIn('The Annual Renewal Fee is due.', TEXT, V)).toBeNull();
  });

  test('a duplicate card id does not take two of the six kept places', () => {
    const whole = catalogOf(loadContent(wholeSetRaw()));
    const ids = cardIndex(whole, TEXT).map((e) => e.id);
    expect(ids.length).toBeGreaterThanOrEqual(READ_CARDS_MAX);
    const ok = new Set(whole.teachable().map((c) => c.id));
    // The first card twice: the sixth distinct card is the seventh given, and its why is checked.
    const cards = [ids[0], ...ids.slice(0, READ_CARDS_MAX)].map((id) => ({ id, why: 'It fits this situation.' }));
    cards[READ_CARDS_MAX] = { ...cards[READ_CARDS_MAX], why: 'Northwind lives with it.' };
    expect(findings(good({ cards }), TEXT, V, ok).map((f) => f.path)).toEqual([`"cards", item ${READ_CARDS_MAX}`]);
  });

  test('ordinary legal prose the reviews found is never refused: hyphenated words, places and nationalities', () => {
    const rows = [
      'Pre-signing diligence matters.',
      'Does the Pre-signing review cover the cap?',
      'The Pre-signing and Post-signing steps differ.',
      'Confirm the Non-compete, the Pre-signing review, and the Go-live date.',
      'In-house counsel, Outside Counsel, and Co-counsel differ.',
      'A New York or Delaware court may hear it.',
      'Which law governs, English or Dutch?',
      'The Delaware-based buyer may object.',
      'A New York-based vendor signs.',
      'Could a Chinese-owned affiliate be a Competitor?',
    ];
    for (const value of rows) expect([value, broughtIn(value, TEXT, V)]).toEqual([value, null]);
  });

  test('a name, a company and a contact the text does not hold are still refused', () => {
    const rows: [string, BroughtIn][] = [
      ['Marcus Bell asked.', 'name'],
      ['Initech objected.', 'name'],
      ['Ms. Ortiz called.', 'name'],
      ['The Okafor-based team objected.', 'name'],
      ['Write to dana@globex.example.', 'contact'],
    ];
    for (const [value, kind] of rows) expect([value, broughtIn(value, TEXT, V)]).toEqual([value, kind]);
  });

  test('a hyphenated name is held when the text holds each of its parts, or the whole', () => {
    const text = `Okafor and Nair want the services agreement ended early. ${TEXT}`;
    expect(broughtIn('Okafor-Nair agreed.', text, V)).toBeNull();
    expect(broughtIn('Okafor-Nair agreed.', `Okafor-Nair wants out. ${TEXT}`, V)).toBeNull();
    expect(broughtIn('Okafor-Smith agreed.', text, V)).toBe('name');
    expect(broughtIn('Okafor-Nair agreed.', `Okafor wants out. ${TEXT}`, V)).toBe('name');
  });

  test('the stated limits: a name of ordinary words, a known word standing alone, an inflected known word the finder misses', () => {
    // "alliance" is a word the cards write; "Freight" is only offered unticked beside it.
    expect(broughtIn('Alliance Freight missed the date.', TEXT, V)).toBeNull();
    expect(broughtIn('Mark said they would sign.', TEXT, V)).toBeNull();
    // "banks" is a word the cards write: the finder does not find "Banks" alone, so it passes.
    expect(findIdentifiers('Banks agreed.', V)).toEqual([]);
    expect(broughtIn('Banks agreed.', TEXT, V)).toBeNull();
    // "Barnes" and "Rogers" the finder does find, so they are refused.
    expect(broughtIn('Barnes signed it.', TEXT, V)).toBe('name');
    expect(broughtIn('Rogers agreed.', TEXT, V)).toBe('name');
  });
});

describe('a short text', () => {
  test('a text too short to read is thin at once, and nothing is sent', async () => {
    expect(wordCount(THIN)).toBeLessThan(OWN_READ_MIN_WORDS);
    const p = new ScriptedProvider([entry(good())]);
    expect(await readOwn(p, small, sent(THIN), V)).toEqual({ ok: true, value: { thin: true } });
    expect(p.calls).toHaveLength(0);
  });

  test('a text of thirty words is sent, and one of twenty-nine is not', async () => {
    const words = TEXT.split(' ');
    const thirty = words.slice(0, OWN_READ_MIN_WORDS).join(' ');
    expect(wordCount(thirty)).toBe(30);
    const p = new ScriptedProvider([entry(good())]);
    await readOwn(p, small, sent(thirty), V);
    expect(p.calls).toHaveLength(1);
    const q = new ScriptedProvider([entry(good())]);
    expect(await readOwn(q, small, sent(words.slice(0, OWN_READ_MIN_WORDS - 1).join(' ')), V)).toEqual({ ok: true, value: { thin: true } });
    expect(q.calls).toHaveLength(0);
  });
});

describe("the reply's size", () => {
  test("the schema's caps are the numbers the prompt states", () => {
    const system = ownReadPrompt(TEXT, cardIndex(small, TEXT)).system;
    const num = (re: RegExp) => Number(re.exec(system)![1]);
    const ids = cardIndex(small, TEXT).map((e) => e.id);
    const schema = ownReadSchema(ids);
    const ok = (over: Partial<ReadReply>) => schema.safeParse(good(over)).success;
    const s = (n: number) => 'a'.repeat(n);

    const restated = num(/"restated": "<at most (\d+) characters>"/);
    expect([ok({ restated: s(restated) }), ok({ restated: s(restated + 1) })]).toEqual([true, false]);

    const statedChars = num(/"stated": \["<at most (\d+) characters>"/);
    const statedItems = num(/"stated": \["<at most \d+ characters>", up to (\d+) in all\]/);
    expect([ok({ stated: [s(statedChars)] }), ok({ stated: [s(statedChars + 1)] })]).toEqual([true, false]);
    expect([ok({ stated: Array(statedItems).fill('x') }), ok({ stated: Array(statedItems + 1).fill('x') })]).toEqual([true, false]);

    const question = num(/"question": "<at most (\d+) characters>"/);
    const why = num(/"question": "<at most \d+ characters>", "why": "<at most (\d+) characters>"/);
    const counselMost = num(/"counsel": \[[^\n]*\}, 1 to (\d+) in all\]/);
    const item = (q: string, w: string) => ({ word: 'what' as const, question: q, why: w });
    expect([ok({ counsel: [item(s(question), 'x')] }), ok({ counsel: [item(s(question + 1), 'x')] })]).toEqual([true, false]);
    expect([ok({ counsel: [item('x', s(why))] }), ok({ counsel: [item('x', s(why + 1))] })]).toEqual([true, false]);
    expect([ok({ counsel: Array(counselMost).fill(item('x', 'y')) }), ok({ counsel: Array(counselMost + 1).fill(item('x', 'y')) })]).toEqual([true, false]);

    const hypothetical = num(/"hypothetical": "<at most (\d+) characters>"/);
    expect([ok({ hypothetical: s(hypothetical) }), ok({ hypothetical: s(hypothetical + 1) })]).toEqual([true, false]);

    const cardWhy = num(/"id": "<an id from the list of habits>", "why": "<at most (\d+) characters>"/);
    const card = (w: string) => ({ id: ids[0], why: w });
    expect([ok({ cards: [card(s(cardWhy))] }), ok({ cards: [card(s(cardWhy + 1))] })]).toEqual([true, false]);
    // The cards: the prompt asks for at most six; more are accepted and cut to six, not refused.
    expect(num(/"cards": \[[^\n]*\}, 1 to (\d+) in all\] \}/)).toBe(READ_CARDS_MAX);
  });

  test('the role text keeps to its slot', () => {
    const system = ownReadPrompt(TEXT, cardIndex(small, TEXT)).system;
    const role = system.split(`\n\n${INDEX_HEAD}`)[0];
    expect(role.length).toBeLessThanOrEqual(cap('role'));
  });
});

describe('the chain', () => {
  const catalog = catalogOf(stubContent(stubCards(300, 7)));
  const six = catalog.teachable().slice(0, 6);
  const reading = (total: number, cards = six): Reading => {
    const parts = [0, 0, 0, 0].map((_, i) => Math.max(0, Math.min(3, total - 3 * i)));
    return {
      ...(good() as Omit<Reading, 'cards' | 'sizing'>), thin: false,
      sizing: { stakes: parts[0], complexity: parts[1], reversibility: parts[2], time: parts[3] },
      cards: cards.map((c, i) => ({ id: c.id, why: `Reason ${i + 1} for this card.` })),
    };
  };

  test('the chain is sized by the sizing and capped by the level', () => {
    // Totals 0 to 3 give one, 4 to 7 three, 8 to 12 six; each capped by the level's point cap.
    const totals = [0, 3, 4, 7, 8, 12];
    const sizes = (level: Level) => totals.map((t) => chainFor(reading(t), catalog, level, []).length);
    expect(totals.map((t) => { const s = reading(t).sizing; return s.stakes + s.complexity + s.reversibility + s.time; })).toEqual(totals);
    expect(sizes('guided')).toEqual([1, 1, 3, 3, POINT_CAPS.guided, POINT_CAPS.guided]);
    expect(sizes('guided')).toEqual([1, 1, 3, 3, 3, 3]);
    expect(sizes('supported')).toEqual([1, 1, 3, 3, 4, 4]);
    expect(sizes('independent')).toEqual([1, 1, 3, 3, 6, 6]);
    // Capped by the cards given, each counted once.
    expect(chainFor(reading(10, [six[0], six[1], six[0]]), catalog, 'independent', [])).toHaveLength(2);
  });

  test('a reason is recorded for every card chosen', () => {
    const records: HabitRecord[] = [];
    const r = reading(10);
    r.cards[1] = { ...r.cards[1], why: `${'A long reason. '.repeat(30)}` };
    const chain = chainFor(r, catalog, 'independent', records);
    expect(new Set(chain.map((t) => t.habit))).toEqual(new Set(six.map((c) => c.id)));
    for (const t of chain) {
      const why = r.cards.find((c) => c.id === t.habit)!.why.trim();
      expect(t.reason.length).toBeGreaterThan(0);
      expect(t.reason.length).toBeLessThanOrEqual(REASON_MAX);
      expect(why.startsWith(t.reason.replace(/…$/, '').trimEnd())).toBe(true);
      expect(t.criterion).toBe(criterionFor(catalog.teachable().find((c) => c.id === t.habit)!, records));
    }
    expect(chain).toEqual(orderChain(chain, catalog));
  });
});

describe('the topic card (Q1)', () => {
  /** Stub habit cards with no topic card among them. */
  const noTopics = catalogOf(stubContent(stubCards(40, 7).filter((c) => (c as { kind: string }).kind !== 'topic')));
  /** What readOwn sends on its first call: the prompt and the schema as a provider receives it. */
  async function firstRequest(catalog: Parameters<typeof readOwn>[1], text: string) {
    const p = new ScriptedProvider([]);
    const spy = vi.spyOn(p, 'structured');
    await readOwn(p, catalog, sent(text), V);
    const req = spy.mock.calls[0][0];
    return { system: req.system, user: req.user, schema: z.toJSONSchema(req.schema) };
  }

  // Nine stub topic cards, listed out of id order: one sharing the text's rare words (which a habit card also holds, so
  // they weigh something), eight sharing none, one of those with a long "what it is".
  const RARE = ['quasar', 'nebula', 'sextant', 'obelisk'];
  const OTHERS = ['topic-tz', 'topic-ty', 'topic-tx', 'topic-tw', 'topic-tv', 'topic-tu', 'topic-tt', 'topic-ts'];
  function topicCatalog(): Catalog {
    const habits = stubCards(40, 7).filter((c) => (c as { kind: string }).kind !== 'topic');
    const others = OTHERS.map((id) => topicCard(id, ['turnip', 'walrus', 'bonfire', 'trumpet'], []));
    others[others.length - 1] = { ...others[others.length - 1], what_it_is: 'A long account of a deal. '.repeat(20).trim() };
    return catalogOf(stubContent([...habits, habitCard({ id: 'shares-rare', words: RARE }), ...others, topicCard('topic-rare', RARE, [])]));
  }
  const TOPIC_HEAD = 'The topic cards you may name, one per line: its id, then what it is.';
  /** The topic lines a prompt carries: those after the topic list's head. */
  const topicLines = (system: string) => system.split(TOPIC_HEAD)[1].trim().split('\n');
  /** A reply the device accepts for RARE_LONG on the topic catalog. */
  const rareReply = (over: Partial<ReadReply> = {}): ReadReply =>
    good({ cards: [{ id: 'shares-rare', why: 'It fits.' }], restated: 'The quasar and the nebula.', stated: ['The sextant.'], title: 'The obelisk', hypothetical: 'No quasar.', ...over });

  test('the prompt is byte-identical to before when the catalog has no topic cards', async () => {
    expect(noTopics.topics()).toEqual([]);
    expect(topicIndex(noTopics, TEXT)).toEqual([]);
    // Captured from the code before topic cards were offered (2026-11-27): the prompt and the schema readOwn sends.
    expect(await firstRequest(noTopics, TEXT)).toEqual(PROMPT_BEFORE_TOPICS);
    expect(ownReadPrompt(TEXT, cardIndex(noTopics, TEXT), [])).toEqual({ system: PROMPT_BEFORE_TOPICS.system, user: PROMPT_BEFORE_TOPICS.user });
    expect(z.toJSONSchema(ownReadSchema(cardIndex(noTopics, TEXT).map((e) => e.id), []))).toEqual(PROMPT_BEFORE_TOPICS.schema);
    // With topics, the same prompt gains its lines; the role says nothing of a topic without them.
    const { system } = await firstRequest(topicCatalog(), RARE_LONG);
    expect(system).toContain(TOPIC_HEAD);
    expect(system).toContain('"topic"');
    expect(PROMPT_BEFORE_TOPICS.system).not.toContain('"topic"');
  });

  test('the reading sees at most six topic cards, the most relevant to the text', async () => {
    const c = topicCatalog();
    expect(c.topics()).toHaveLength(9);
    expect(OWN_TOPIC_SHORTLIST).toBe(6);
    const list = topicIndex(c, RARE_LONG);
    expect(list).toHaveLength(OWN_TOPIC_SHORTLIST);
    expect(list[0].id).toBe('topic-rare');
    // Each line is its id and what it is, cut to 160 characters; the long one is cut, not dropped.
    for (const e of list) expect(`${e.id}: ${e.line}`.length).toBeLessThanOrEqual(TOPIC_LINE_MAX);
    const long = list.find((e) => e.id === 'topic-ts')!;
    expect(`${long.id}: ${long.line}`).toHaveLength(TOPIC_LINE_MAX);
    expect(list.find((e) => e.id === 'topic-rare')!.line).toBe('quasar, nebula, sextant, obelisk.');
    // What readOwn sends: these six, in this order, in the card slot after the habits.
    const { system } = await firstRequest(c, RARE_LONG);
    expect(topicLines(system)).toEqual(list.map((e) => `- ${e.id}: ${e.line}`));
    expect(system.indexOf(INDEX_HEAD)).toBeLessThan(system.indexOf(TOPIC_HEAD));
  });

  test('topics the text scores the same are listed by id, the same every time', () => {
    const c = topicCatalog();
    const ids = topicIndex(c, RARE_LONG).map((e) => e.id);
    expect(ids).toEqual(['topic-rare', 'topic-ts', 'topic-tt', 'topic-tu', 'topic-tv', 'topic-tw']);
    expect(topicIndex(c, RARE_LONG).map((e) => e.id)).toEqual(ids);
  });

  test('a topic id that was not sent is refused and asked for again', async () => {
    const c = topicCatalog();
    const sentIds = topicIndex(c, RARE_LONG).map((e) => e.id);
    // A topic card the catalog holds but the list did not send, and an id of no card at all.
    expect(sentIds).not.toContain('topic-tz');
    const once = new ScriptedProvider([entry(rareReply({ topic: 'topic-tz' })), entry(rareReply({ topic: 'topic-rare' }))]);
    const ok = await readOwn(once, c, sent(RARE_LONG), V);
    expect(once.calls).toHaveLength(2);
    expect(ok.ok && !ok.value.thin && ok.value.topic).toBe('topic-rare');

    const bad = rareReply({ topic: 'no-such-topic' });
    const never = new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => entry(bad)));
    const r = await readOwn(never, c, sent(RARE_LONG), V);
    expect(!r.ok && r.reason).toBe('unusable');
    expect(never.calls).toHaveLength(1 + MAX_REASKS);
  });

  test('a reading that names no topic, or reads a catalog with none, has no topic', async () => {
    const c = topicCatalog();
    const none = await readOwn(new ScriptedProvider([entry(rareReply({ topic: null }))]), c, sent(RARE_LONG), V);
    expect(none.ok && !none.value.thin && none.value.topic).toBeNull();
    // With no topic card in the catalog, the reply has no topic to give, and one given is not read.
    const index = cardIndex(noTopics, TEXT);
    const reply = good({ cards: [{ id: index[0].id, why: 'It fits.' }] });
    const r = await readOwn(new ScriptedProvider([entry({ ...reply, topic: 'topic-rare' })]), noTopics, sent(TEXT), V);
    expect(r.ok && !r.value.thin && r.value.topic).toBeNull();
  });

  test('the read prompt with both indexes fits its slots at three thousand characters', () => {
    // On the bundled set, at the longest text.
    const catalog = catalogOf(loadContent(wholeSetRaw()));
    const text = 'a quiet deal with a vendor on data and a renewal date '.repeat(60).slice(0, OWN_TEXT_MAX);
    expect(text).toHaveLength(3000);
    const topics = topicIndex(catalog, text);
    expect(topics.length).toBe(Math.min(OWN_TOPIC_SHORTLIST, catalog.topics().length));
    const p = ownReadPrompt(text, cardIndex(catalog, text), topics);
    expect(indexLines(p.system).filter((l) => l.startsWith('- ')).length).toBeGreaterThanOrEqual(OWN_SHORTLIST);
    expect(p.user).toContain(text);
    // At the worst case: twelve habit lines and six topic lines, every id and line long. Every line is kept.
    const habits = Array.from({ length: OWN_SHORTLIST }, (_, i) => ({ id: `card-${'x'.repeat(90)}-${i}`, line: 'y'.repeat(INDEX_LINE_MAX) }));
    const many = Array.from({ length: OWN_TOPIC_SHORTLIST }, (_, i) => ({ id: `topic-${'x'.repeat(40)}-${i}`, line: 'z'.repeat(400) }));
    const worst = ownReadPrompt(text, habits, many);
    const [role, rest] = [worst.system.split(`\n\n${INDEX_HEAD}`)[0], worst.system.slice(worst.system.indexOf(INDEX_HEAD))];
    // Both loans: the role, with its topic lines, borrows the answer slot; the card slot, with the topic list after the
    // habits' index, borrows the point slot. Neither is filled by the reading, and neither heading is printed.
    expect(role.length).toBeGreaterThan(cap('role'));
    expect(role.length).toBeLessThanOrEqual(roomOf('role', ['answer']));
    expect(rest.length).toBeGreaterThan(cap('card'));
    expect(rest.length).toBeLessThanOrEqual(roomOf('card', ['point']));
    expect(worst.user).not.toContain('ANSWER');
    expect(worst.user).not.toContain('POINT');
    // A re-ask still has its conversation room: the longest feedback fits beside the worst case.
    expect(() => assemble({ role: role, card: rest, scenario: text, conversation: 'f'.repeat(cap('conversation')) }, { lend: [{ to: 'role', from: ['answer'] }, { to: 'card', from: ['point'] }] })).not.toThrow();
    expect(topicLines(worst.system)).toHaveLength(OWN_TOPIC_SHORTLIST);
    topicLines(worst.system).forEach((l, i) => {
      expect(l.startsWith(`- ${many[i].id}: z`)).toBe(true);
      expect(l.length).toBeLessThanOrEqual(2 + TOPIC_LINE_MAX);
    });
    const habitLines = rest.split(`\n\n${TOPIC_HEAD}`)[0].split('\n').slice(1);
    expect(habitLines).toHaveLength(OWN_SHORTLIST);
    habitLines.forEach((l, i) => expect(l.startsWith(`- ${habits[i].id}: y`)).toBe(true));
  });

  test("the habits' index block is byte-identical with and without topics, on the bundled set", () => {
    const catalog = catalogOf(loadContent(wholeSetRaw()));
    const texts = [
      'a quiet deal with a vendor on data and a renewal date '.repeat(60).slice(0, OWN_TEXT_MAX),
      TEXT,
      'The customer wants a liability cap raised for data breaches before the renewal is signed next week by procurement.',
    ];
    for (const text of texts) {
      const index = cardIndex(catalog, text);
      const topics = topicIndex(catalog, text);
      expect(topics.length).toBeGreaterThan(0);
      const without = ownReadPrompt(text, index).system;
      const withTopics = ownReadPrompt(text, index, topics).system;
      const habitsBlock = (system: string) => system.slice(system.indexOf(INDEX_HEAD)).split(`\n\n${TOPIC_HEAD}`)[0];
      expect(habitsBlock(withTopics)).toBe(habitsBlock(without));
      // and the without-topics block is the whole card slot, as before
      expect(without.endsWith(habitsBlock(without))).toBe(true);
    }
  });

  describe('topic scoring', () => {
    /** Twenty habit cards: one holds the rare words, nineteen hold the common ones; filler words keep each card its own. */
    const filler = (i: number) => `fill${String.fromCharCode(97 + i)}${String.fromCharCode(97 + i)}`;
    const habits = [
      habitCard({ id: 'h-rare', words: ['zircon', 'yttria', 'fillzz'] }),
      ...Array.from({ length: 19 }, (_, i) => habitCard({ id: `h-common-${String(i).padStart(2, '0')}`, words: ['copper', 'marble', filler(i)] })),
    ];
    const catalogWith = (topics: object[]) => catalogOf(stubContent([...habits, ...topics]));
    const QUERY = 'zircon yttria copper marble';

    test('a rare word the text shares outweighs two common ones: the device weighs each stem, it does not count them', () => {
      const c = catalogWith([
        topicCard('topic-x', ['zircon', 'pelican', 'quiver'], []),
        topicCard('topic-y', ['copper', 'marble', 'lantern'], []),
      ]);
      const index = c.index();
      // The weights the score uses: the rare stem is held by one habit, the common ones by nineteen of twenty.
      expect(index.weight('zircon')).toBeGreaterThan(index.weight('copper') + index.weight('marble'));
      // A plain count would put topic-y (two shared stems) before topic-x (one); the weighted score puts topic-x first.
      expect(topicIndex(c, QUERY).map((e) => e.id)).toEqual(['topic-x', 'topic-y']);
    });

    test("a topic's score is divided by the root of how many stems it holds", () => {
      const others = ['ammonite', 'basalt', 'cobalt', 'dynamo', 'embers', 'falcon', 'garnet'];
      const c = catalogWith([
        // one shared rare stem in eight: w/√8
        topicCard('topic-a-many', ['zircon', ...others], []),
        // one shared rare stem in three: w/√3
        topicCard('topic-b-few', ['zircon', 'pelican', 'quiver'], []),
        // two shared rare stems in eight: 2w/√8
        topicCard('topic-c-two', ['zircon', 'yttria', ...others.slice(1)], []),
      ]);
      // √ normalisation: c (0.71w), b (0.58w), a (0.35w). Unnormalised: c, then a and b tied, by id. By size: b, c, a.
      expect(topicIndex(c, QUERY).map((e) => e.id)).toEqual(['topic-c-two', 'topic-b-few', 'topic-a-many']);
    });
  });
});
