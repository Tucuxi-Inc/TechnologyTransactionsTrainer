// Copy batch 14: the lines the triage screens show beyond batch 13 (M262 to M325), drafted for the lead's review. Held character for
// character, with batch 13's wording, spelling, frozen-id and id-shape guards and its header rule: the header says Draft, or "Final:
// marked by the lead, <date> (doc …", and never both, so the lead marking it changes only the header.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b14 from './copy-batch-14';

const FILE = 'copy-batch-14.ts';

const BATCH14: Array<[string, string, string]> = [
  ['M262', b14.START_CANCEL, 'Cancel'],
  ['M263', b14.QUESTION_SEND, 'Send to the mentor'],
  ['M264', b14.QUESTION_DESTINATION('Anthropic', 'claude-x'), 'Your question will be sent to Anthropic, model claude-x.'],
  ['M265', b14.NOTICE_HEADING, 'Before your document is sent'],
  ['M266', b14.DOCUMENT_DESTINATION('Ollama', 'qwen3:14b'), 'Your document will be sent to Ollama, model qwen3:14b.'],
  ['M267', b14.READING_TRIAGE, 'The mentor is reading…'],
  ['M268', b14.READ_TRY_AGAIN, 'Try again'],
  ['M269', b14.PARTY_GROUP(2), 'Party 2'],
  ['M270', b14.FACT_BOX(3), 'Fact 3'],
  ['M271', b14.DELETE_TRIAGE_CONFIRM, 'Yes, delete it'],
  ['M272', b14.KEEP_TRIAGE, 'Keep it'],
  ['M273', b14.TRIAGE_TO_HOME, 'Back to Home'],
  ['M274', b14.STEP_LATER, 'This step is not in this build yet.'],
  ['M275', b14.TRIAGE_FAILED, "That couldn't be opened. Try again."],
  ['M276', b14.TO_SORT, 'Go on to the sort'],
  ['M277', b14.CONTEXT_BACK, 'Go back to where you were'],
  ['M278', b14.DOCUMENT_LABEL, 'Your document'],
  ['M279', b14.CHOOSE_ONE, 'Choose one'],
  ['M280', b14.SIDE_NEEDED, 'Still needed: which side you are on.'],
  ['M281', b14.SAVE_CALL, 'Save this call'],
  ['M282', b14.UNDO_REASON_LABEL, 'Why, in your own words'],
  ['M283', b14.UNDOABLE_NEEDED, 'Still needed: whether it can be undone.'],
  ['M284', b14.CALL_SAVED, 'Saved.'],
  ['M285', b14.PRESSING, 'The mentor is looking at your call…'],
  ['M286', b14.SAVE_ADVICE, 'Save my advice'],
  ['M287', b14.ADVICE_SENTENCES(3, 5), '3 of 5 sentences'],
  ['M288', b14.ADVICE_NEEDED, 'Still needed: your overall advice to the team.'],
  ['M289', b14.READING_STOPPED, "The mentor's reading of the document stopped. You can keep going, or try again."],
  ['M290', b14.UNDO_REASON_NEEDED, 'Still needed: why it can or cannot be undone.'],
  ['M291', b14.UNSAVED_CALL('Ending on notice'), 'Still needed: save your call on "Ending on notice", or it will not be kept.'],
  ['M292', b14.TO_REFLECT, 'Go on to reflect'],
  ['M293', b14.DEPTH_NONE_LEFT, 'Every issue on your list has been taken into depth.'],
  ['M294', b14.REVISE_SAVED, 'Your revised call is saved, and your habit map with it.'],
  ['M295', b14.READBACK_CALL_COUNT('Trade it for something', 2), 'Trade it for something: 2'],
  ['M296', b14.READBACK_NO_PRESS, 'The mentor did not press on any of your calls.'],
  ['M297', b14.READBACK_MOVE('Why now', 'Met', 'Practiced'), 'Why now: Met to Practiced'],
  ['M298', b14.READBACK_NOTHING_MOVED, 'Nothing on your habit map moved with this triage.'],
  ['M299', b14.FINISH_TRIAGE, 'Finish this triage'],
  ['M300', b14.TRIAGE_FINISHED, 'This triage is finished. Your issues list stays here to export.'],
  ['M301', b14.EDIT_ISSUE, 'Edit'],
  ['M302', b14.SAVE_ISSUE_EDIT, 'Save the change'],
  ['M303', b14.USE_SELECTED_WORDS, 'Use the words now selected'],
  ['M304', b14.REMOVE_ISSUE, 'Remove'],
  ['M305', b14.REMOVE_ISSUE_ASK('Ending on notice'), 'Remove "Ending on notice" from your list? Your call on it goes with it.'],
  ['M306', b14.REMOVE_ISSUE_CONFIRM, 'Yes, remove it'],
  ['M307', b14.QUOTE_PICKER, 'Choose words to quote with the keyboard'],
  ['M308', b14.QUOTE_SECTION_LABEL, 'Section'],
  ['M309', b14.QUOTE_FROM_LABEL, 'From'],
  ['M310', b14.QUOTE_TO_LABEL, 'To'],
  ['M311', b14.QUOTE_TAKE, 'Quote these words'],
  [
    'M312',
    b14.CALLS_ESTIMATE(4, 19, 'Anthropic'),
    'Working through this document takes about 4 to 19 calls to Anthropic. Each call counts toward your use of Anthropic, as any other would.',
  ],
  ['M313', b14.NOT_KEPT, "That couldn't be kept on this device. Nothing was sent. Try again."],
  ['M314', b14.DEPTH_UNREAD, "Where this session stands couldn't be read on this device."],
  ['M315', b14.DEPTH_EDIT_LABEL, 'The text the mentor reads for this issue'],
  ['M316', b14.DEPTH_EDIT_LINE, 'Change it so it says what you mean. The mentor reads it again; nothing it wrote is in this text.'],
  ['M317', b14.DEPTH_READ_AGAIN, 'Read it again'],
  ['M318', b14.NO_CALL('Liability cap'), 'Still needed: make a call on "Liability cap".'],
  ['M319', b14.DOCUMENT_REMOVED, 'Your document was removed from this device. Nothing was sent.'],
  ['M320', b14.QUESTION_REMOVED, 'Your question was removed from this device. Nothing was sent.'],
  ['M321', b14.EXPORT_HOLDS_TRIAGES, 'Export everything includes the documents you uploaded and their triages.'],
  [
    'M322',
    b14.QUESTION_CALLS_ESTIMATE(2, 17, 'Ollama'),
    'Working through this question takes about 2 to 17 calls to Ollama. Each call counts toward your use of Ollama, as any other would.',
  ],
  [
    'M323',
    b14.DEPTH_NEEDS_TRIAGE,
    'This session came from working through a draft or question. Continuing it needs a version of the app with that turned on. Nothing was sent.',
  ],
  ['M324', b14.PRESS_REPLY_NEEDED, 'Still needed: your answer to the mentor, before you keep or change your call.'],
  [
    'M325',
    b14.DEPTH_TRIAGE_GONE,
    "This session came from working through a draft or question that isn't on this device or couldn't be read, so it can't be continued. Nothing was sent.",
  ],
];

/** The frozen test content's card ids, statement ids and their tails (as batch 13's test reads them). */
function frozenIds(): string[] {
  const root = join(import.meta.dirname, '..', 'test-content');
  const cards = readdirSync(join(root, 'cards')).filter((n) => n.endsWith('.json'))
    .map((n) => (JSON.parse(readFileSync(join(root, 'cards', n), 'utf8')) as { id: string }).id);
  const statements: string[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x !== null && typeof x === 'object') {
      const id = (x as { id?: unknown }).id;
      if (typeof id === 'string') statements.push(id);
      Object.values(x).forEach(walk);
    }
  };
  walk(JSON.parse(readFileSync(join(root, 'orchestration.json'), 'utf8')));
  return [...new Set([...cards, ...statements, ...statements.map((s) => s.slice(s.lastIndexOf('.') + 1))])];
}

/** The number each export's doc comment gives it. */
function numbersIn(file: string): Record<string, string> {
  const src = readFileSync(join(import.meta.dirname, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)\s*\nexport const (\w+)/g)) {
    out[m[2]] = /^\/\*\*\s*\*?\s*(M\d+)\b/.exec(m[1])?.[1] ?? '';
  }
  for (const m of src.matchAll(/^export (?:const|function|let|var)\s+(\w+)/gm)) if (!(m[1] in out)) out[m[1]] = '';
  return out;
}

/** Every text the module exports: a function is called with sample fields. */
function everyExportedText(): Array<{ label: string; text: string }> {
  return Object.entries(b14 as Record<string, unknown>).flatMap(([name, v]) => {
    const texts = typeof v === 'function' ? [(v as (...a: unknown[]) => string)('placeholder', 'placeholder'), (v as (...a: unknown[]) => string)(2, 3)] : [v];
    return texts.map((text) => ({ label: name, text: text as string }));
  });
}

const header = (src: string): string => /^\s*\/\*([\s\S]*?)\*\//.exec(src)?.[1] ?? '';

describe('copy batch 14', () => {
  test('every line is exported, character for character', () => {
    for (const [num, got, want] of BATCH14) expect(got, num).toBe(want);
  });

  test("every export is a numbered line, the numbers are exactly the table's, and they run on from batch 13: M262 to M325", () => {
    const numbers = numbersIn(FILE);
    expect(Object.keys(b14).sort()).toEqual(Object.keys(numbers).sort());
    for (const name of Object.keys(b14)) expect(numbers[name], `${name} has no number`).toMatch(/^M\d+$/);
    const nums = BATCH14.map(([n]) => Number(n.slice(1)));
    expect(new Set(Object.values(numbers))).toEqual(new Set(BATCH14.map(([n]) => n)));
    expect(new Set(Object.values(numbers)).size, 'two exports share a number').toBe(Object.keys(numbers).length);
    expect(nums).toEqual(nums.map((_, i) => 262 + i));
    expect(nums.at(-1)).toBe(325);
  });

  test('a provider, model or number goes in as given: a "$" in it is a character, never a replacement pattern', () => {
    expect(b14.DOCUMENT_DESTINATION('a$&b', "c$'d")).toContain("a$&b, model c$'d");
    expect(b14.QUESTION_DESTINATION('$1', 'm')).toContain('$1');
  });

  test('no exported text says wrong or incorrect, a percent, a score or a rank, British spellings, "email" or "corpus"', () => {
    for (const { label, text } of everyExportedText()) {
      expect(typeof text, label).toBe('string');
      expect(text, label).not.toMatch(/\b(wrong|incorrect)\b/i);
      expect(text, label).not.toMatch(/%|\bpercent|\bscor(e|es|ed|ing)\b|\brank/i);
      expect(text, label).not.toMatch(/practis|judgement|analys|recognis/i);
      expect(text, label).not.toMatch(/source_skill|\bemails?\b|\bcorpus\b/i);
    }
  });

  test('no exported text contains a card id or a statement id of the frozen content, or its tail', () => {
    const ids = frozenIds();
    expect(ids.length).toBeGreaterThan(8);
    for (const { label, text } of everyExportedText()) {
      for (const id of ids) expect(text.toLowerCase().includes(id.toLowerCase()), `${label} names ${id}`).toBe(false);
    }
  });

  test('no exported text has the shape of an id', () => {
    for (const { label, text } of everyExportedText()) expect(text, label).not.toMatch(/\b[a-z]+(?:[._-][a-z0-9]+){2,}\b/);
  });

  test('the header says Draft, or Final as marked by the lead on a doc, and never both', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    const h = header(src);
    const draft = /\bDraft:/.test(h);
    const final = /\bFinal: marked by the lead, \d{4}-\d{2}-\d{2} \(doc /.test(h);
    expect(draft !== final, `Draft ${draft}, Final ${final}`).toBe(true);
    if (draft) expect(h).toContain("Draft: for the lead's review, 2026-12-07. Not Final.");
    if (final) expect(src).not.toMatch(/\bDraft\b/);
    // Outside the header, neither word marks the batch.
    expect(src.slice(src.indexOf('*/') + 2)).not.toMatch(/\bDraft:|\bFinal:/);
  });

  test('the header says Final, marked by the lead on doc 65dc1564 rev 103, in his words, with no Draft left', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    expect(header(src)).toContain('Final: marked by the lead, 2026-12-07 (doc 65dc1564, rev 103; his words, "Yes, mark them all Final").');
    expect(src).not.toMatch(/\bDraft\b/);
  });
});
