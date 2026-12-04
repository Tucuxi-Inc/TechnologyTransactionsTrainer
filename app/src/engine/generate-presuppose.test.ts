// A suggested question may not take for granted what its own fact tells (Task 20's real run, ruling R-T20-1): "What is the specific
// objective of their exclusivity demand?" on the fact that holds the exclusivity. Test content and the scripted situation only.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { colleagueFor, feedback, generatedProblems, situationFindings, situationFrom } from '@/engine/generate';
import type { Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { PRESUPPOSED_PROBLEM, presupposedIn } from '@/engine/generate-checks';
import { assembleScenario } from '@/engine/generate-shape';
import type { GeneratePlan } from '@/engine/picker';
import { REASON } from '@/engine/picker';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const ID = 'g-157';
const situation: Situation = situationFrom(reply, colleagueFor(ID), 'API integration partnership').situation;
const plan: GeneratePlan = {
  source: 'generate',
  level: 'guided',
  kind: 'routine',
  targets: [
    { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh },
    { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
    { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fits },
  ],
  industry: 'logistics platform',
  dealType: 'API integration partnership',
  topics: ['liability-caps'],
  contrastWith: null,
  lenses: ['stakes', 'assumptions', 'adversary'],
  anchor: 'who-else-is-affected',
};

/** The situation with one fact's question replaced. */
const asking = (word: 'who' | 'what' | 'when' | 'where' | 'why' | 'how', question: string): Situation => ({
  ...situation,
  facts: { ...situation.facts, [word]: { ...situation.facts[word], question } },
});
const suggestionLines = (s: Situation) => situationFindings(s, plan, content, ID).filter((f) => f.path.startsWith('suggestions.'));
const TOLD = `${situation.title}\n${situation.ask.name}\n${situation.ask.role}\n${situation.ask.text}\n${situation.brief}`;
const WHAT = situation.facts.what.text; // "The API only suggests routes. Tidewell's own equipment runs the cooling units, ..."

describe('a suggested question that takes its own fact for granted (Task 20)', () => {
  test('the scripted situation, whose questions ask without assuming, is not refused by the rule', () => {
    expect(suggestionLines(situation)).toEqual([]);
  });

  test('a word after "their" that only its own fact holds is refused, with a plain line quoting the question\'s words', () => {
    const s = asking('what', 'What do we promise about their cooling units?');
    const found = suggestionLines(s);
    expect(found.map((f) => f.problem)).toEqual([
      'suggestions.1.text: takes for granted "cooling", "units", which only the what fact tells; the learner has to ask for it',
    ]);
    // The runner counts these by the head of the problem (review L6).
    expect(found.every((f) => PRESUPPOSED_PROBLEM.test(f.problem))).toBe(true);
    const line = (feedback(found) ?? '').split('\n')[1];
    expect(line).toBe('- the what fact\'s question: assumes something only the what fact tells ("cooling", "units"); the learner has to ask for it; ask it without assuming that');
    expect(line.length).toBeLessThanOrEqual(200);
  });

  test('the whole scenario is held to the same rule', () => {
    const s = asking('what', 'What do we promise about their cooling units?');
    expect(generatedProblems(assembleScenario(s, points, plan, ID, 'scripted'), content, plan)).toContain(
      'suggestions.1.text: takes for granted "cooling", "units", which only the what fact tells; the learner has to ask for it',
    );
  });

  test("a name's possessive counts as one, and the words it covers are at most two", () => {
    // "Tidewell's own equipment" : "own" is short of four letters; "equipment" is the fact's and told nowhere.
    expect(presupposedIn("Who maintains Tidewell's own equipment?", WHAT, TOLD)).toEqual(['equipment']);
    // Three words on, "units" is past the window.
    expect(presupposedIn('What controls their trucks and cooling units?', WHAT, TOLD)).toEqual([]);
  });

  test('a word the brief or the ask already holds is not taken for granted', () => {
    // "refrigerated" stands in the brief, "lawyer" in the ask.
    expect(presupposedIn("What does Tidewell's lawyer want?", situation.facts.what.text, TOLD)).toEqual([]);
    expect(presupposedIn('What does their refrigerated fleet need?', 'The refrigerated vans need constant routing.', TOLD)).toEqual([]);
  });

  test('a word that another fact holds, and not this one, is not this question\'s to give away', () => {
    // "cooling" is the what fact's; on the when fact's question it is not refused by this rule.
    expect(suggestionLines(asking('when', 'When do their cooling units ship?'))).toEqual([]);
  });

  test('the rule reads only the what, when and why questions', () => {
    const HOW = situation.facts.how.text; // "... One refrigerated load of Tidewell's can be worth $300,000."
    expect(presupposedIn("How much is Tidewell's load worth?", HOW, TOLD)).toEqual(['load', 'worth']);
    expect(suggestionLines(asking('how', "How much is Tidewell's load worth?"))).toEqual([]);
    expect(suggestionLines(asking('why', "Why is Tidewell's load at risk?")).map((f) => f.path)).toEqual([]);
    // The same words on the why fact's question, where the why fact holds them, are refused.
    // (Not the colleague's own name, which the rule leaves alone: review L3.)
    const s = { ...asking('why', "Why does Tidewell's trade show matter?") };
    expect(suggestionLines(s).map((f) => f.problem)).toEqual(['suggestions.4.text: takes for granted "trade", "show", which only the why fact tells; the learner has to ask for it']);
  });

  test('a word with no possessive before it is not refused (the stated miss: "the exclusivity period" is not caught)', () => {
    expect(presupposedIn('What do we promise about the cooling units?', WHAT, TOLD)).toEqual([]);
  });

  test('the window ends with its sentence (review L2)', () => {
    // "its" closes the first sentence; "Cooling units" opens the next, so they are not what it takes for granted.
    expect(presupposedIn('What do we owe on its. Cooling units?', WHAT, TOLD)).toEqual([]);
    // The same words in the same sentence are.
    expect(presupposedIn('What do we owe on its cooling units?', WHAT, TOLD)).toEqual(['cooling', 'units']);
  });

  test('"her" as the object of a verb is not a possessive (review L3)', () => {
    const fact = 'The contract was sent to Ingrid last week with a cooling schedule.';
    expect(presupposedIn('When did we send her the contract?', fact, TOLD)).toEqual([]);
    expect(presupposedIn('When did we send her a cooling schedule?', fact, TOLD)).toEqual([]);
    // As a possessive it still counts.
    expect(presupposedIn('When was her cooling schedule sent?', fact, TOLD)).toEqual(['cooling', 'schedule']);
  });

  test("a possessive on the colleague's own name is not one: the colleague's things are the learner's own side's (review L3)", () => {
    const name = situation.ask.name;
    expect(presupposedIn(`What does ${name}'s cooling plan need?`, WHAT, TOLD, name)).toEqual([]);
    expect(suggestionLines(asking('what', `What does ${name}'s cooling plan need?`))).toEqual([]);
    // Another name's still counts.
    expect(presupposedIn("What does Tidewell's cooling plan need?", WHAT, TOLD, name)).toEqual(['cooling']);
  });

  test('the shape of the real case, with invented names: the brief never mentions exclusivity, the fact holds it, and "their exclusivity demand" is refused', () => {
    const s: Situation = {
      ...situation,
      facts: {
        ...situation.facts,
        what: { ...situation.facts.what, text: 'Tidewell wants eighteen months of exclusivity on the new routing channel.', question: 'What is the specific objective of their exclusivity demand?' },
      },
    };
    expect(TOLD.toLowerCase()).not.toContain('exclusiv');
    expect(suggestionLines(s).map((f) => f.problem)).toEqual([
      'suggestions.1.text: takes for granted "exclusivity", which only the what fact tells; the learner has to ask for it',
    ]);
  });

  test('a contraction is not a possessive', () => {
    expect(presupposedIn("What's cooling units' reach, and where's equipment kept?", WHAT, TOLD)).toEqual([]);
    expect(presupposedIn("It's equipment they run?", WHAT, TOLD)).toEqual([]);
  });

  test('a word compared in another number or form is the same word', () => {
    expect(presupposedIn('What runs their cooling unit?', WHAT, TOLD)).toEqual(['cooling', 'unit']);
  });
});
