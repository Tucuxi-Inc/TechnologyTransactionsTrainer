// M3's final copy, in two batches. The plan's two tables hold the texts; this test holds them again, character for character,
// so a reworded line fails here. The lead marked them on the copy page, 2026-11-27; the modules say "Final".
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b5 from './copy-batch-5';
import * as b6 from './copy-batch-6';
import { REASON } from '@/engine/picker';

/** [number, what the module exports for it, the tabled text]. Functions are called with sample fields. */
const BATCH5: Array<[string, string, string]> = [
  ['M1', b5.SEE_MAP, 'See your habit map'],
  ['M2', b5.COUNTS_NONE_TAUGHT(3, 2), '3 practiced, 2 repeated, none taught back yet.'],
  ['M3', b5.COUNTS_TAUGHT(3, 2, 1), '3 practiced, 2 repeated, 1 taught back.'],
  ['M4', b5.MAP_HEADING, 'Your habit map'],
  ['M5', b5.AI_READING_LINE, "This is the AI mentor's reading of your answers."],
  ['M6', b5.LAYER_EXPERT, "The expert's habits"],
  ['M7', b5.LAYER_GENERAL, 'General reasoning moves'],
  ['M8', b5.TIER_3, 'Deciding what a situation needs'],
  ['M9', b5.TIER_2, 'Working with people and situations'],
  ['M10', b5.TIER_1, 'Core moves and deal knowledge'],
  ['M11', b5.FILTER_GROUP, 'Show habits from'],
  ['M12', b5.FILTER_ALL, 'All'],
  ['M13', b5.FILTER_EXPERT, "An expert's work"],
  ['M14', b5.FILTER_RESEARCH, 'Published research'],
  ['M15', b5.FILTER_AI, 'Drafted by an AI model'],
  ['M16', b5.VIEW_MAP, 'Map'],
  ['M17', b5.VIEW_LIST, 'List'],
  ['M18', b5.NOT_MET_YET, 'Not met yet'],
  ['M19 met', b5.STATE_LABEL.met, 'Met'],
  ['M19 practised', b5.STATE_LABEL.practised, 'Practiced'],
  ['M19 repeated', b5.STATE_LABEL.repeated, 'Repeated'],
  ['M19 taught_back', b5.STATE_LABEL.taught_back, 'Taught back'],
  ['M20', b5.PANEL_BUILDS_ON, 'General moves it builds on'],
  ['M21', b5.PANEL_ADDS(' X '), "What the expert's habit adds:  X "],
  ['M22', b5.PANEL_EVIDENCE, 'Your evidence'],
  ['M23', b5.PANEL_NO_EVIDENCE, 'No evidence yet. This habit has not come up in your sessions.'],
  ['M24', b5.EVIDENCE_SCENARIO_GONE, 'A scenario you deleted'],
  ['M25', b5.EVIDENCE_OWN('T'), 'Your own: T'],
  ['M26', b5.PANEL_TOPIC_CARDS, 'Deal knowledge it works with'],
  ['M27', b5.PANEL_READ_CARD, 'Read the whole card'],
  ['M28', b5.PANEL_CLOSE, 'Close'],
  ['M29', b5.MAP_HINT, 'Choose a habit or a deal knowledge card to read it. A habit also shows your evidence.'],
  ['M30', b5.MAP_LABEL(7, 4), 'Habit map: 7 habits in two layers, and 4 deal knowledge cards'],
  ['M31', b5.TEACH_OFFER, 'Teach it back'],
  ['M32', b5.TEACH_NOT_YET_OPEN, 'Teach-back opens once this habit is Repeated.'],
  ['M33', b5.TEACH_ASK('H'), 'Explain H to a first-year, as you would at their desk: when you would use it, and when you would not. Keep it to 150 words.'],
  ['M34', b5.TEACH_COUNTER(9), '9 of 150 words'],
  ['M35', b5.TEACH_OVER, 'That is over 150 words. Cut it down to send it.'],
  ['M36', b5.TEACH_SEND, 'Send to the first-year'],
  ['M37', b5.TEACH_WAITING, 'The first-year is reading your explanation…'],
  ['M38', b5.TEACH_SPEAKER, 'A first-year (simulated)'],
  ['M39', b5.TEACH_ANSWER_BOX, 'Your answer'],
  ['M40', b5.TEACH_SEND_ANSWER, 'Send your answer'],
  ['M41', b5.TEACH_CREDITED, "Taught back. Your explanation covered when to use it and when not, and your answer took up the first-year's question."],
  ['M42', b5.TEACH_CARD_WORDS, 'Words taken straight from the card are not counted. Say it your own way.'],
  ['M43', b5.TEACH_NOT_YET, 'Not taught back yet.'],
  ['M44', b5.TEACH_WHEN_MISSING, 'Your explanation did not yet say when you would use it.'],
  ['M45', b5.TEACH_WHEN_NOT_MISSING, 'Your explanation did not yet say when you would not.'],
  ['M46', b5.TEACH_ANSWER_MISSING, "Your answer did not yet take up the first-year's question."],
  ['M47', b5.TEACH_STANDING, 'The first-year and the mentor here are written by an AI model. Nothing here is legal advice.'],
  ['M48', b5.TEACH_LEAVE, 'Back to the map'],
  ['M49', b5.REFLECT_NOW_REPEATED('H'), 'H is now Repeated. You can teach it back from your habit map.'],
  ['M50', b5.PAST_SESSIONS_HEADING, 'Past sessions'],
  ['M51', b5.PAST_SESSIONS_EMPTY, 'No finished sessions yet.'],
  ['M52', b5.PAST_SESSION_FINISHED('D'), 'Finished D'],
  ['M53', b5.REPLAY_HEADING, 'What the mentor did'],
  ['M54', b5.REPLAY_LINK, 'See what the mentor chose, on the map'],
  ['M55', b5.REPLAY_LEAD, 'The mentor chose these habits for this session, in this order:'],
  ['M56', b5.REPLAY_NO_PLAN, 'No reason was recorded for this session.'],
  ['M57', b5.REPLAY_OWN, 'The reasons here were written by an AI model from your text.'],
  ['M58', b5.REPLAY_BEFORE_ANY, 'After your first session, this shows which habits the mentor chose, in what order, and why.'],
  ['M59', b5.TOPIC_BAND, 'Deal knowledge'],
  ['M60', b5.TOPIC_NODE_LABEL('N'), 'N, deal knowledge'],
  ['M61', b5.TOPIC_PANEL_HABITS, 'Habits it works with'],
  ['M62', b5.TOPIC_PANEL_RELATED, 'Related deal knowledge'],
  ['M63', b5.TOPIC_NO_PROGRESS, 'Deal knowledge is not read from your answers, so it shows no progress here.'],
  ['M64', b5.CARD_WHAT_IT_IS, 'What it is'],
  ['M65', b5.CARD_WHY_BUSINESS_CARES, 'Why the business cares'],
  ['M66', b5.CARD_USUAL_POSITIONS, 'Usual positions'],
  ['M67', b5.CARD_WHAT_TO_ASK, 'What to ask'],
  ['M68', b5.CARD_PITFALLS, 'Pitfalls'],
  ['M69', b5.CARD_CHECK_QUESTIONS, 'Check questions'],
  ['M70', b5.CARD_TERMS, 'Terms'],
  ['M71', b5.CARD_WHEN_TO_USE, 'When to use it'],
  ['M72', b5.CARD_WHEN_NOT_TO, 'When not to'],
  ['M73', b5.CARD_KEY_IDEAS, 'Key ideas'],
  ['M74', b5.CARD_WRONG_TURNS, 'Usual wrong turns'],
  ['M75', b5.CARD_WHAT_TO_LOOK_FOR, 'What to look for'],
  ['M76', b5.CARD_EXAMPLES, 'Examples'],
  ['M77', b5.EVIDENCE_OUTSIDE_CHAIN, "Came up in your answer outside this session's chain."],
  ['M78', b5.OWN_TOPIC_LINE('N'), 'From the topic card N.'],
];

const BATCH6: Array<[string, string, string]> = [
  ['X1', b6.EXPLAINER_HEADING, 'How the mentor was built'],
  ['X2', b6.EXPLAINER_SECTION_1, "From an expert's work to a mentor"],
  ['X3', b6.EXPLAINER_SECTION_2, 'The habit map'],
  ['X4', b6.EXPLAINER_SECTION_3, 'What the mentor did'],
  ['X5', b6.EXPLAINER_SECTION_4, 'The six questions and "whether"'],
  ['X6', b6.STORY_1_NAME, 'Captured'],
  ['X7', b6.STORY_1_TEXT, 'Reasoning approaches mapped from an expert in technology transactions, together with general reasoning skills that are widely recognized.'],
  ['X8', b6.STORY_2_NAME, 'Named and reviewed'],
  ['X9', b6.STORY_2_TEXT, 'Each recurring move became a habit, with a name, when to use it and when not to. The expert reviewed every one.'],
  ['X10', b6.STORY_3_NAME, 'Orchestrated'],
  ['X11', b6.STORY_3_TEXT, 'For each scenario the mentor picks the few habits it calls for, and their order, from the situation: who holds the leverage, what is at stake, and what can be undone later.'],
  ['X12', b6.STORY_CAVEAT, 'These habits are one of many ways someone might approach problem solving in this space.'],
  ['X13', b6.MAPPER_LINE, 'The method is public. The [Public Reasoning Mapper] shows how anyone can map reasoning from their own material.'],
  ['X14', b6.STORY_REPLAY, 'Play it again'],
  ['X15', b6.SIX_WHETHER, 'Whether: the doubt that comes first. Does this need thinking through here, and how far, given everything else in the situation?'],
  ['X16', b6.SIX_WHO, 'Who: doubt about other minds. What does each person want, and how do they see it? (Seeing it from their side.)'],
  ['X17', b6.SIX_WHAT, 'What: doubt about attention. What actually matters here, and what have you not looked at? (Moving your attention.)'],
  ['X18', b6.SIX_WHEN, 'When: doubt about time. What follows, and when, if you act now or wait? (Thinking through consequences.)'],
  ['X19', b6.SIX_WHERE, 'Where: doubt about context. What rules, setting or limits shape the choice? (Weighing the constraints.)'],
  ['X20', b6.SIX_WHY, 'Why: doubt about your own reactions. Why do you want this answer, and is that feeling steering you? (Checking your own reactions.)'],
  ['X21', b6.SIX_HOW, 'How: doubt about your own process. Is the way you are working on this sound? (Watching your own thinking.)'],
  ['X22', b6.SIX_CAPTION, 'A good question this case does not need is still a good question. Knowing when to leave it is the skill.'],
  ['X23', b6.ABOUT_HEADING, 'About this app'],
  ['X24', b6.ABOUT_WHY, 'Junior people are losing access to mentors. Starting roles are getting fewer as senior people lean on AI, and not enough is being built for those new to the profession or practice area. This app uses AI the other way round: to help a person learn.'],
  ['X25', b6.ABOUT_TEACHES, 'What it teaches is the hard part of professional judgment:'],
  ['X26', b6.ABOUT_BULLET_1, 'the who, what, when, where, why and how questions that gather the context a problem needs;'],
  ['X27', b6.ABOUT_BULLET_2, 'whether each of those questions matters, given the other cues in the situation;'],
  ['X28', b6.ABOUT_BULLET_3, 'how to model the other minds involved, and act with awareness of context.'],
  ['X29', b6.ABOUT_WHAT, 'It is practice with an AI mentor built from an expert\'s reviewed habits. It is not legal advice.'],
  ['X30', b6.ABOUT_WHO, 'Tucuxi, Inc. gives it away for personal, non-commercial use.'],
  ['X31', b6.HOW_BUILT_LINK, 'How the mentor was built'],
  ['X32', b6.EXPLAINER_MAP_NO_EVIDENCE, 'Your own progress shows here once you have done a session.'],
  ['X33', b6.SIX_THEORY, "This is Tucuxi's working theory of where reasoning starts. Part of it is established and part is still a hypothesis."],
];

const ALL = [...BATCH5, ...BATCH6];

/** Exports that carry no number of their own, each with the reason. Anything else exported must have a numbered doc comment. */
const NON_NUMBERED: Record<string, string> = {
  REASON: 'the picker\'s eleven reasons (E1 to E11), re-exported from the engine',
  MAPPER_LINK_TEXT: 'derived from X13 (the words in its brackets); not a line of its own',
};

const SOURCES = { 'copy-batch-5.ts': b5 as Record<string, unknown>, 'copy-batch-6.ts': b6 as Record<string, unknown> };

/** The source of a module, and the number its doc comment gives each `export const` ('' when the comment has none). */
function numbersIn(file: string): Record<string, string> {
  const src = readFileSync(join(import.meta.dirname, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)\s*\nexport const (\w+)/g)) {
    out[m[2]] = /^\/\*\*\s*\*?\s*([MX]\d+)\b/.exec(m[1])?.[1] ?? '';
  }
  // A bare `export const` with no comment before it, or an `export { … }` or `export function`, is found here and fails below.
  for (const m of src.matchAll(/^export (?:const|function|let|var)\s+(\w+)/gm)) if (!(m[1] in out)) out[m[1]] = '';
  for (const m of src.matchAll(/^export \{([^}]*)\}/gm)) for (const n of m[1].split(',').map((s) => s.trim()).filter(Boolean)) out[n] = '';
  return out;
}

/** Every text either module exports, whatever its form: strings, functions called with placeholders, STATE_LABEL's and REASON's values. */
function everyExportedText(): Array<{ label: string; number: string; text: string }> {
  const out: Array<{ label: string; number: string; text: string }> = [];
  for (const [file, mod] of Object.entries(SOURCES)) {
    const numbers = numbersIn(file);
    for (const [name, v] of Object.entries(mod)) {
      const number = numbers[name] || (name === 'REASON' ? 'E' : '');
      const add = (suffix: string, text: unknown) => {
        expect(typeof text, `${name}${suffix}`).toBe('string');
        out.push({ label: `${file} ${name}${suffix}`, number, text: text as string });
      };
      if (typeof v === 'string') add('', v);
      else if (typeof v === 'function') add('()', (v as (...a: string[]) => string)('placeholder', 'placeholder', 'placeholder'));
      else for (const [k, s] of Object.entries(v as Record<string, unknown>)) add(`.${k}`, s);
    }
  }
  return out;
}

/** The frozen test content's card ids, statement ids and the tails of the statement ids (a real id's tail names it as well). */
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

describe('M3 copy: both batches', () => {
  test('every line of the plan\'s two tables is exported, character for character', () => {
    for (const [num, got, want] of ALL) expect(got, num).toBe(want);
    // 111 numbered lines; M19 is four strings, so 114 strings are held.
    expect(new Set(ALL.map(([n]) => n.split(' ')[0])).size).toBe(111);
    expect(ALL.length).toBe(114);
  });

  test('the states are keyed on exactly the five literals', () => {
    expect(Object.keys(b5.STATE_LABEL).sort()).toEqual(['met', 'none', 'practised', 'repeated', 'taught_back']);
    expect(b5.STATE_LABEL.none).toBe(b5.NOT_MET_YET);
  });

  test('the picker\'s eleven reasons are re-exported, not copied', () => {
    expect(b5.REASON).toBe(REASON);
  });

  test('X13 holds its link text in brackets, and the link text is the words between them', () => {
    expect(b6.MAPPER_LINE).toContain(`[${b6.MAPPER_LINK_TEXT}]`);
    expect(b6.MAPPER_LINK_TEXT).toBe(b6.MAPPER_LINE.slice(b6.MAPPER_LINE.indexOf('[') + 1, b6.MAPPER_LINE.indexOf(']')));
    expect(b6.MAPPER_LINK_TEXT).toBe('Public Reasoning Mapper');
  });

  test('every export of both modules is a numbered line or is listed, with its reason, as not numbered', () => {
    for (const [file, mod] of Object.entries(SOURCES)) {
      const numbers = numbersIn(file);
      // The runtime exports and the source's `export` statements name the same things.
      expect(Object.keys(mod).sort(), file).toEqual(Object.keys(numbers).sort());
      for (const name of Object.keys(mod)) {
        if (name in NON_NUMBERED) expect(numbers[name] ?? '', `${file} ${name} is listed as not numbered`).not.toMatch(/^[MX]\d+$/);
        else expect(numbers[name], `${file} ${name} has no number in its doc comment`).toMatch(/^[MX]\d+$/);
      }
    }
    // The numbers the doc comments give are exactly the 111 of the tables, and each number is on a constant the table holds.
    const doc = Object.values(SOURCES).flatMap((_, i) => Object.values(numbersIn(Object.keys(SOURCES)[i]))).filter(Boolean);
    const tabled = new Set(ALL.map(([n]) => n.split(' ')[0]));
    expect(new Set(doc)).toEqual(tabled);
    // Every exported text (functions called with placeholders, STATE_LABEL and REASON values) is read by the guards below.
    expect(everyExportedText().length).toBeGreaterThan(ALL.length);
  });

  test('no exported text says wrong or incorrect, a percent, a score or a rank', () => {
    for (const { label, number, text } of everyExportedText()) {
      // M74 is a card heading ("Usual wrong turns"), not a verdict on an answer. Exempt by number only; the copy page flags it for the lead.
      if (number !== 'M74') expect(text, label).not.toMatch(/\b(wrong|incorrect)\b/i);
      expect(text, label).not.toMatch(/%|\bpercent|\bscor(e|es|ed|ing)\b|\brank/i);
    }
  });

  test('no exported text uses British spelling of practice, judgment, analyze or recognize', () => {
    // STATE_LABEL's key `practised` is a key, not text; only its values are read.
    for (const { label, text } of everyExportedText()) expect(text, label).not.toMatch(/practis|judgement|analys|recognis/i);
  });

  test('no exported text contains a card id or a statement id of the frozen content, or its tail', () => {
    const ids = frozenIds();
    expect(ids.length).toBeGreaterThan(8);
    for (const { label, text } of everyExportedText()) {
      for (const id of ids) expect(text.toLowerCase().includes(id.toLowerCase()), `${label} names ${id}`).toBe(false);
    }
  });

  test('no exported text says "source_skill", "email" or "corpus", or has the shape of an id', () => {
    for (const { label, text } of everyExportedText()) {
      expect(text, label).not.toMatch(/source_skill|\bemails?\b|\bcorpus\b/i);
      expect(text, label).not.toMatch(/\b[a-z]+(?:[._-][a-z0-9]+){2,}\b/); // an id-shaped token: three or more parts joined by . _ or -
    }
  });

  test('both headers say Final, marked by the lead', () => {
    for (const f of ['copy-batch-5.ts', 'copy-batch-6.ts']) {
      expect(readFileSync(join(import.meta.dirname, f), 'utf8').slice(0, 400), f).toContain('Final: marked by the lead, 2026-11-27.');
    }
  });
});
