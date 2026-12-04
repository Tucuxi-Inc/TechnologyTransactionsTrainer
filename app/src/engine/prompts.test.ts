import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { BudgetError, CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import { ENDING_FOR_MODEL } from '@/engine/ladder';
import { ownScenario } from '@/engine/own/own-test-kit';
import { LESS_LEVELS } from '@/engine/less-point';
import type { Point } from '@/content/schema';
import pinFacts from '@/engine/fixtures/read-before-facts-block.json';
import {
  FACTS_GIVEN_HEADING, LEARNERS_ANSWER_HEADING,
  acknowledgePrompt, draftNotePrompt, hasNothingEntry, matchFactPrompt, PARTIAL_ANSWER_RULE, readAnswerPrompt, readPressReplyPrompt, variantPrompt, VOICE_BASE_RULES, VOICE_FOLLOW_UP_RULES,
  VOICE_NARRATIVE_RULES, VOICE_OWN_RULES, VOICE_RULES, VOICE_RULES_NO_QUESTION,
} from '@/engine/prompts';

const fx = testContent();
const s = fx.scenario('friday-signature');
const card = fx.habit('who-else-is-affected');
const point = s.points[0];
const answer = 'Support and finance will live with it after the sale.';
const lines = (n: number) => Array.from({ length: n }, (_, i) => `${String(i).padStart(3, '0')} ${'y'.repeat(76)}`);
const total = (p: { system: string; user: string }) => p.system.length + p.user.length;
const none = (p: { notices: unknown[] }) => p.notices.map(() => false);

describe('prompt builders', () => {
  test('the read prompt is the same size after 1 turn and after 100', () => {
    const size = (n: number) => total(readAnswerPrompt(s, card, point, answer, lines(n), none(point)));
    const maxTotalChars = Object.values(SLOTS).reduce((a, b) => a + b, 0) * CHARS_PER_TOKEN;
    expect(size(40)).toBeGreaterThan(size(1));
    expect(size(100)).toBe(size(40));
    expect(size(100)).toBeLessThanOrEqual(maxTotalChars);
  });

  test('prompts that write mentor text carry the voice rules', () => {
    for (const p of [acknowledgePrompt(card, 'Support', answer), draftNotePrompt(s, answer, s.facts)]) {
      expect(p.system).toContain(VOICE_RULES);
    }
    // The changed-fact note asks nothing (ruling P-7), so it carries the same rules without the line that asks one question at a time.
    expect(variantPrompt(s, answer).system).toContain(VOICE_RULES_NO_QUESTION);
    expect(VOICE_RULES_NO_QUESTION).toBe(VOICE_RULES.replace('\n- Ask one question at a time, short enough to read at a glance.', ''));
    expect(variantPrompt(s, answer).system).not.toMatch(/one question at a time/i);
    expect(VOICE_RULES).toMatch(/never.*"wrong"/i);
    expect(VOICE_RULES).toMatch(/generic praise/i);
    expect(VOICE_RULES).toMatch(/one question at a time/i);
    expect(readAnswerPrompt(s, card, point, answer, [], none(point)).system).not.toContain(VOICE_RULES);
  });

  test("the acknowledgement's rule no longer asks for a habit to be named", () => {
    const RULE = "- Say something specific that was right, in the learner's own words. Do not name a habit.";
    // The one rule line told to the model, exactly, in every voice that had the old one.
    expect(VOICE_RULES.split('\n')).toContain(RULE);
    expect(VOICE_BASE_RULES.split('\n')).toContain(RULE);
    expect(VOICE_RULES_NO_QUESTION.split('\n')).toContain(RULE);
    for (const text of [VOICE_RULES, VOICE_BASE_RULES, VOICE_RULES_NO_QUESTION]) expect(text).not.toContain('name the habit');
    // The prompt of a written or bundled session's acknowledgement asks for no name anywhere: not in the voice, not in its own instruction.
    const plain = acknowledgePrompt(card, 'Support', answer);
    const laddered = acknowledgePrompt(card, 'q', answer, undefined, { rung: 'competent', ending: 'unaided' });
    const whole = acknowledgePrompt(card, 'q', answer, undefined, undefined, undefined, undefined, true);
    for (const p of [plain, laddered, whole]) {
      expect(p.system).toContain(RULE);
      expect(p.system).not.toMatch(/name the habit/i);
      expect(p.system).toContain('Say what the learner got right in their own words. Do not ask a question.');
    }
    // The prompts that drop the rule keep dropping it: a follow-up, an own scenario's, and the narrative's.
    expect(VOICE_FOLLOW_UP_RULES).not.toContain('Say something specific that was right');
    expect(VOICE_OWN_RULES).not.toContain('Say something specific that was right');
    expect(VOICE_NARRATIVE_RULES).not.toContain('Say something specific that was right');
    // An own session's acknowledgement is not changed by this: its own instruction still says what it said.
    const ownAck = acknowledgePrompt(card, 'q', answer, undefined, undefined, 'RULES');
    expect(ownAck.system).toContain(
      "Write one or two sentences of plain text, with no markdown and no JSON. Say what the answer shows of the habit, in the learner's own words, and name the habit. Say nothing about the matter itself. Do not ask a question.",
    );
    expect(ownAck.system).not.toContain(RULE);
  });

  test('VOICE_RULES is unchanged: the base rules with the partial-answer rule, joined as before', () => {
    expect(VOICE_RULES).toBe(
      [
        'Voice: you are an unnamed mentor, a patient senior colleague: warm, direct, unhurried.',
        "- Say something specific that was right, in the learner's own words. Do not name a habit.",
        '- Never give generic praise. Nothing like "Great job" or "Good thinking" that could attach to any answer.',
        '- Never use the words "wrong" or "incorrect". A miss is "not yet". A partial answer is named as partial: "you have half of it".',
        '- Never pretend. Do not call an answer right to be kind.',
        '- Asking for help is normal; treat it as what a junior does with a mentor.',
        '- Ask one question at a time, short enough to read at a glance.',
        '- Use plain words. Explain a term of art the first time it appears.',
      ].join('\n'),
    );
    expect(PARTIAL_ANSWER_RULE).toBe('A partial answer is named as partial: "you have half of it".');
    expect(VOICE_BASE_RULES).not.toContain(PARTIAL_ANSWER_RULE);
    expect(VOICE_BASE_RULES).toContain('- Never use the words "wrong" or "incorrect". A miss is "not yet".');
    // The base rules are VOICE_RULES with only the partial-answer rule taken out.
    expect(VOICE_RULES.replace(` ${PARTIAL_ANSWER_RULE}`, '')).toBe(VOICE_BASE_RULES);
  });

  test('the reason is asked for without the partial-answer rule; a plain acknowledgement keeps every voice rule', () => {
    const laddered = acknowledgePrompt(card, 'q', answer, undefined, { rung: 'competent', ending: 'unaided' });
    expect(laddered.system).toContain(VOICE_BASE_RULES);
    expect(laddered.system).not.toContain(PARTIAL_ANSWER_RULE);
    expect(laddered.system).not.toContain('you have half of it');
    expect(acknowledgePrompt(card, 'q', answer).system).toContain(VOICE_RULES);
    expect(acknowledgePrompt(fx.habit(s.points[2].habit), '', 'Three times the annual fees.', s.points[2]).system).toContain(VOICE_RULES);
  });

  test('the ladder note carries the next level\'s line without naming that level', () => {
    const yesIf = fx.habit(s.points[2].habit);
    const at = (rung: 'novice' | 'competent' | 'expert') => acknowledgePrompt(yesIf, 'q', answer, undefined, { rung, ending: 'unaided' }).user;
    expect(at('competent')).toContain(`What the next level up looks like: "${yesIf.levels.expert}"`);
    expect(at('competent')).not.toContain('Expert');
    expect(at('novice')).toContain(`What the next level up looks like: "${yesIf.levels.competent}"`);
    expect(at('expert')).not.toContain('next level up');
    // In order: the rung's line, then the next level's, then how the point went.
    const c = at('competent');
    expect(c.indexOf('This answer reads as:')).toBeLessThan(c.indexOf('What the next level up looks like:'));
    expect(c.indexOf('What the next level up looks like:')).toBeLessThan(c.indexOf('How the point went:'));
    expect(acknowledgePrompt(yesIf, 'q', answer).user).not.toContain('next level up');
  });

  test('the read prompt lists the point’s notices in order and names the key one', () => {
    const p = readAnswerPrompt(s, card, point, answer, [], none(point));
    const at = point.notices.map((n) => p.user.indexOf(n.text));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    const numbered = point.notices.map((n, i) => p.user.split('\n').find((l) => l.includes(n.text)) ?? `missing ${i}`);
    expect(numbered[0]).toMatch(/^1 \(key\)\. /);
    numbered.slice(1).forEach((l, i) => {
      expect(l).toMatch(new RegExp(`^${i + 2}\\. `));
      expect(l).not.toContain('(key)');
    });
    expect(p.user.match(/\(key\)/g)).toHaveLength(1);
    expect(p.system).toMatch(/exactly one entry per listed notice/);
    const target = card.criteria.find((c) => c.id === point.target)!;
    expect(p.system).toContain(target.statement);
    expect(p.system).toContain(card.id);
    expect(p.system).toContain('"specifics"');
  });

  test('the read prompt marks already-found specifics and asks for nothing on them', () => {
    const fresh = readAnswerPrompt(s, card, point, answer, [], none(point));
    expect(fresh.user).not.toContain('(already found)');
    expect(fresh.system).not.toMatch(/already found/);
    const p = readAnswerPrompt(s, card, point, answer, [], [false, true, false]);
    const rows = p.user.split('\n');
    expect(rows).toContain(`2 (already found). ${point.notices[1].text}`);
    expect(rows).toContain(`1 (key). ${point.notices[0].text}`);
    expect(rows).toContain(`3. ${point.notices[2].text}`);
    expect(p.user.match(/\(already found\)/g)).toHaveLength(1);
    expect(p.system).toContain('Do not judge notices marked already found: give shown false and an empty quote');
  });

  test('the read prompt carries the card\'s three level lines and asks for one placement', () => {
    const p = readAnswerPrompt(s, card, point, answer, [], none(point));
    const sys = p.system.split('\n');
    const at = sys.indexOf('Levels for this habit:');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(sys.slice(at + 1, at + 4)).toEqual([
      `Novice: ${card.levels.novice}`,
      `Competent: ${card.levels.competent}`,
      `Expert: ${card.levels.expert}`,
    ]);
    expect(p.system).toContain('"placement"');
    expect(p.system).toContain('where this answer sits on those levels');
    expect(p.system).toMatch(/"novice" \| "competent" \| "expert"/);
    // A long level line is fitted, not allowed to crowd the card slot.
    const long = { ...card, levels: { ...card.levels, expert: 'e'.repeat(900) } };
    const q = readAnswerPrompt(s, long, point, answer, [], none(point));
    const line = q.system.split('\n').find((l) => l.startsWith('Expert: '))!;
    expect(line.length).toBe('Expert: '.length + 300);
  });

  test('the read prompt asks for a quote per specific, copied word for word', () => {
    const p = readAnswerPrompt(s, card, point, answer, [], none(point));
    expect(p.system).toContain('"quote"');
    expect(p.system).toContain(
      'copied word for word from the learner\'s answers, at least three words, or the whole answer if it is shorter than six words',
    );
    expect(p.system).not.toContain('"shows"');
  });

  test('the read prompt never carries a notice\'s label', () => {
    for (const pt of s.points) {
      const p = readAnswerPrompt(s, fx.habit(pt.habit), pt, answer, [], pt.notices.map((_, i) => i === 1));
      const all = `${p.system}\n${p.user}`;
      for (const n of pt.notices) {
        expect(all).toContain(n.text);
        expect(all).not.toContain(n.label);
      }
    }
  });

  test('the read prompt fits every slot at the answer cap with every specific found', () => {
    const pressPoint = s.points[2];
    const build = () =>
      readAnswerPrompt(s, fx.habit(pressPoint.habit), pressPoint, 'a'.repeat(MAX_ANSWER_CHARS), lines(100), pressPoint.notices.map(() => true));
    expect(build).not.toThrow();
    expect(build().system.length).toBeLessThanOrEqual((SLOTS.role + SLOTS.card) * CHARS_PER_TOKEN + 2);
  });

  test('on a point with a press, the read prompt marks that notice and asks for the same care on it', () => {
    const pressPoint = s.points[2];
    const press = pressPoint.press!;
    const p = readAnswerPrompt(s, fx.habit(pressPoint.habit), pressPoint, 'Yes, if they confirm it.', [], none(pressPoint));
    const line = p.user.split('\n').find((l) => l.includes(pressPoint.notices[press.notice].text))!;
    expect(line).toMatch(new RegExp(`^${press.notice + 1} \\(follow-up\\)\\. `));
    expect(p.user.match(/\(follow-up\)/g)).toHaveLength(1);
    expect(p.user.match(/\(key\)/g)).toHaveLength(1);
    expect(p.system).toMatch(/"\(follow-up\)"/);
    expect(p.system).toMatch(/showing the key notice does not show it/i);
    // The press's own words are the mentor's to say, never the reader's to see.
    expect(p.user).not.toContain(press.tell);
    expect(p.system).not.toContain(press.tell);
  });

  test('when the pressed notice is already found, it is marked so and the role says nothing of a follow-up', () => {
    const pressPoint = s.points[2];
    const N = pressPoint.press!.notice;
    const p = readAnswerPrompt(s, fx.habit(pressPoint.habit), pressPoint, 'Yes, if they confirm it.', [], pressPoint.notices.map((_, i) => i === N));
    expect(p.user.split('\n')).toContain(`${N + 1} (already found). ${pressPoint.notices[N].text}`);
    expect(`${p.system}\n${p.user}`).not.toContain('(follow-up)');
    expect(p.system).not.toMatch(/showing the key notice does not show it/i);
  });

  test('on a point with no press, the read prompt says nothing about a follow-up', () => {
    const p = readAnswerPrompt(s, card, point, answer, [], none(point));
    expect(p.user).not.toContain('(follow-up)');
    expect(p.system).not.toContain('(follow-up)');
  });

  describe('the acknowledgement of a reply to a press', () => {
    const pressPoint = s.points[2];
    const press = pressPoint.press!;
    const yesIf = fx.habit(pressPoint.habit);

    test('is told which idea the reply supplied and which question it answered, and to say what the reply added', () => {
      const p = acknowledgePrompt(yesIf, '', 'Three times the annual fees.', pressPoint);
      expect(p.user).toContain(`Follow-up question the learner answered: ${press.question}`);
      expect(p.user).toContain(`Idea their reply supplied: ${pressPoint.notices[press.notice].text}`);
      expect(p.system).toMatch(/say what their reply added/i);
      expect(p.system).toMatch(/do not ask a question/i);
      expect(p.system).toContain(VOICE_RULES);
      expect(p.user).not.toContain(press.tell);
      expect(p.user).not.toContain(pressPoint.reveal);
    });

    test('an ordinary acknowledgement is unchanged: no follow-up, no idea', () => {
      const p = acknowledgePrompt(yesIf, 'q', answer);
      expect(`${p.system}\n${p.user}`).not.toMatch(/follow-up|Idea their reply supplied/i);
      // It no longer asks for the habit to be named: the device names it (Task 11).
      expect(p.system).not.toMatch(/name the habit/);
      expect(p.system).toContain('Do not name a habit.');
    });

    test('a reply to a press is never placed on the ladder', () => {
      expect(() => acknowledgePrompt(yesIf, '', 'Three times the annual fees.', pressPoint, { rung: 'competent', ending: 'unaided_pressed' })).toThrow(/not placed/);
    });

    test('the ladder note says truthfully how the point went, and the reason is asked for in the level lines\' own words', () => {
      const p = acknowledgePrompt(yesIf, 'q', answer, undefined, { rung: 'competent', ending: 'unaided_pressed' });
      expect(p.user).toContain(`How the point went: ${ENDING_FOR_MODEL.unaided_pressed}`);
      expect(p.user).not.toContain('Found, one further question');
      expect(p.user).toContain(`This answer reads as: Competent ("${yesIf.levels.competent}")`);
      expect(p.system).toContain('Say why the answer reads at that level from what it shows against the level lines given, in the words of those level lines.');
      expect(p.system).toContain('Do not call the answer "partial", "incomplete" or "half".');
      expect(p.system).toContain("Say what the answer shows and what, from the next level's line, would move it up.");
      expect(p.system).toContain('Do not say the key idea came after a question unless "How the point went" says it did.');
      // Without a ladder note, none of it.
      const plain = acknowledgePrompt(yesIf, 'q', answer);
      expect(plain.system).not.toContain('partial", "incomplete"');
      expect(plain.user).not.toContain('How the point went');
    });

    test('the longest ladder note fits the point slot at the answer cap: a pressed ending below Expert, with the next level\'s line', () => {
      // Every level line over its 300-character fit, so both lines in the note are as long as they get.
      const long = { ...yesIf, levels: { novice: 'n'.repeat(900), competent: 'c'.repeat(900), expert: 'e'.repeat(900) } };
      const longest = Object.keys(ENDING_FOR_MODEL).reduce((a, b) => (ENDING_FOR_MODEL[b as keyof typeof ENDING_FOR_MODEL].length > ENDING_FOR_MODEL[a as keyof typeof ENDING_FOR_MODEL].length ? b : a)) as keyof typeof ENDING_FOR_MODEL;
      expect(longest).toMatch(/_pressed$/);
      for (const rung of ['novice', 'competent'] as const) {
        const p = acknowledgePrompt(long, 'q'.repeat(5000), 'a'.repeat(MAX_ANSWER_CHARS), undefined, { rung, ending: longest });
        const slot = p.user.split('\n\n').find((part) => part.startsWith('POINT\n'))!;
        expect(slot).toContain('What the next level up looks like: ');
        expect(slot).toContain(ENDING_FOR_MODEL[longest]);
        expect(slot.length - 'POINT\n'.length).toBeLessThanOrEqual(SLOTS.point * CHARS_PER_TOKEN);
      }
    });

    test('a point with no press cannot be acknowledged as a reply', () => {
      expect(() => acknowledgePrompt(card, '', answer, point)).toThrow(/no press/);
    });
  });

  describe('the prompt that reads a reply to a press', () => {
    const pressPoint = s.points[2];
    const press = pressPoint.press!;
    const idea = pressPoint.notices[press.notice].text;

    test('asks one yes or no about the one idea pressed, against the press question', () => {
      const p = readPressReplyPrompt(s, pressPoint, 'Three times the annual fees.', []);
      expect(p.system).toContain('{ "supplies": boolean, "quote": ');
      expect(p.system).toContain('"quote" is copied word for word from the learner\'s reply, at least three words, or the whole reply if it is shorter than six words');
      expect(p.system).toMatch(/a few words that answer the question are enough/i);
      expect(p.system).toMatch(/You write nothing the learner reads/);
      expect(p.system).not.toContain(VOICE_RULES);
      expect(p.user).toContain(`Follow-up question put to the learner: ${press.question}`);
      expect(p.user).toContain(`Idea looked for: ${idea}`);
      expect(p.user).toContain('Three times the annual fees.');
    });

    test('carries no other notice, and none of the mentor’s scripted lines', () => {
      const p = readPressReplyPrompt(s, pressPoint, 'x', []);
      const text = `${p.system}\n${p.user}`;
      pressPoint.notices.forEach((n, i) => {
        if (i !== press.notice) expect(text).not.toContain(n.text);
      });
      expect(text).not.toContain(press.tell);
      expect(text).not.toContain(pressPoint.reveal);
    });

    test('keeps the newest of the conversation, and is the same size after 1 turn and after 100', () => {
      const size = (n: number) => total(readPressReplyPrompt(s, pressPoint, 'x', lines(n)));
      expect(size(100)).toBe(size(40));
      expect(readPressReplyPrompt(s, pressPoint, 'x', lines(100)).user).toContain(lines(100).at(-1)!);
    });

    test('refuses a reply over the answer limit, and a point with no press', () => {
      expect(() => readPressReplyPrompt(s, pressPoint, 'r'.repeat(MAX_ANSWER_CHARS), [])).not.toThrow();
      expect(() => readPressReplyPrompt(s, pressPoint, 'r'.repeat(MAX_ANSWER_CHARS + 1), [])).toThrow(BudgetError);
      expect(() => readPressReplyPrompt(s, point, 'x', [])).toThrow(/no press/);
    });

    test('fits every slot', () => {
      const p = readPressReplyPrompt(s, pressPoint, answer, lines(5));
      expect(p.system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
    });
  });

  test('the read prompt never carries the reveal or any criterion reasoning', () => {
    const p = readAnswerPrompt(s, card, point, answer, [], none(point));
    const all = `${p.system}\n${p.user}`;
    expect(all).not.toContain(point.reveal);
    expect(all).not.toContain(point.reveal.slice(0, 40));
    for (const c of card.criteria) expect(all).not.toContain(c.reasoning);
    for (const pt of s.points.slice(1)) expect(all).not.toContain(pt.reveal);
  });

  test('the fact-matching prompt offers only this scenario’s fact ids', () => {
    const p = matchFactPrompt(s, 'Who handles complaints?');
    const text = `${p.system}\n${p.user}`;
    for (const f of s.facts) expect(text).toContain(`- ${f.id}:`);
    const listed = [...p.user.matchAll(/^- ([\w-]+):/gm)].map((m) => m[1]);
    expect(listed.sort()).toEqual(s.facts.map((f) => f.id).sort());
    expect(p.system).toContain('"fact"');
    expect(p.user).toContain('Who handles complaints?');
  });

  test('each builder tells the model its reply shape', () => {
    expect(draftNotePrompt(s, answer, []).system).toContain('"note"');
    expect(draftNotePrompt(s, answer, []).system).toContain('600');
    expect(variantPrompt(s, answer).system).toContain('"note"');
    expect(acknowledgePrompt(card, '', answer).system).toMatch(/one or two sentences/);
    expect(acknowledgePrompt(card, '', answer).system).toMatch(/Do not ask a question/);
  });

  test('the draft and variant prompts carry their scenario material', () => {
    const d = draftNotePrompt(s, answer, s.facts.slice(0, 2));
    expect(d.user).toContain(s.advise.audience);
    for (const g of s.advise.good_points) expect(d.user).toContain(g);
    expect(d.user).toContain(s.facts[0].text);
    const v = variantPrompt(s, answer);
    expect(v.user).toContain(s.variant.changed_fact);
    expect(v.user).toContain(s.variant.why);
    expect(v.user).toMatch(/no longer holds/);
  });

  test('an answer of exactly MAX_ANSWER_CHARS assembles; one more throws', () => {
    const ok = 'a'.repeat(MAX_ANSWER_CHARS);
    expect(() => readAnswerPrompt(s, card, point, ok, [], none(point))).not.toThrow();
    expect(() => acknowledgePrompt(card, '', ok)).not.toThrow();
    expect(() => draftNotePrompt(s, ok, [])).not.toThrow();
    expect(() => variantPrompt(s, ok)).not.toThrow();
    expect(() => matchFactPrompt(s, ok)).not.toThrow();
    const over = ok + 'a';
    expect(() => readAnswerPrompt(s, card, point, over, [], none(point))).toThrow(BudgetError);
    expect(() => acknowledgePrompt(card, '', over)).toThrow(BudgetError);
    expect(() => draftNotePrompt(s, over, [])).toThrow(BudgetError);
    expect(() => variantPrompt(s, over)).toThrow(BudgetError);
    expect(() => matchFactPrompt(s, over)).toThrow(BudgetError);
  });

  test('a long scenario is trimmed to fit its slot instead of throwing', () => {
    const long = { ...s, facts: Array.from({ length: 12 }, (_, i) => ({ ...s.facts[0], id: `f${i}`, text: 'z'.repeat(2000) })) };
    expect(() => matchFactPrompt(long, 'q')).not.toThrow();
    expect(() => draftNotePrompt(long, 'q', long.facts)).not.toThrow();
  });

  test('every real prompt fits every slot', () => {
    const role = SLOTS.role * CHARS_PER_TOKEN;
    for (const p of [
      matchFactPrompt(s, 'q'), readAnswerPrompt(s, card, point, answer, lines(5), none(point)), acknowledgePrompt(card, 'q', answer),
      draftNotePrompt(s, answer, s.facts), variantPrompt(s, answer),
    ]) expect(p.system.length).toBeLessThanOrEqual(role + SLOTS.card * CHARS_PER_TOKEN + 2);
  });

  test('acknowledgePrompt never throws for a valid answer, whatever the quote', () => {
    const max = 'a'.repeat(MAX_ANSWER_CHARS);
    const short = 'Support carries it.';
    for (const [ans, q] of [[max, 'q'.repeat(300)], [max, 'q'.repeat(5000)], [short, 'q'.repeat(5000)], [max, '']] as const) {
      const p = acknowledgePrompt(card, q, ans);
      expect(p.user).toContain(ans);
      expect(p.user.length).toBeLessThanOrEqual(SLOTS.answer * CHARS_PER_TOKEN + 20);
    }
    expect(acknowledgePrompt(card, 'q'.repeat(5000), short).user).toContain('q'.repeat(100));
  });

  test('the read prompt lists the scenario’s habit ids for touched, and only from that list', () => {
    const p = readAnswerPrompt(s, card, point, answer, [], none(point));
    for (const id of new Set(s.points.map((x) => x.habit))) expect(p.user).toContain(id);
    expect(p.system).toMatch(/only ids from the "Habit card ids" list/);
    expect(p.system).toMatch(/may be empty/);
    expect(p.user).toMatch(/Habit card ids "touched" may use: /);
  });
});

describe('the read prompt with the earlier points\' answers', () => {
  const HEAD = 'What the learner wrote at earlier points of this session:';
  const RULE = "Judge this answer first. Where this answer states a notice, quote this answer's words. Only for a notice this answer does not state, and that the learner already stated in the earlier answers above, mark it shown and quote those earlier words.";
  const recent = ['mentor: A question?', 'learner: An answer.'];
  const ROOM = SLOTS.conversation * CHARS_PER_TOKEN;
  /** The conversation slot's text, as the user text carries it. */
  const conversationOf = (user: string) => user.split('RECENT CONVERSATION\n')[1].split('\n\nLEARNER\n')[0];
  const sha = (p: { system: string; user: string }) => createHash('sha256').update(`${p.system}\u0000${p.user}`).digest('hex');

  test("the first point's prompt is what it was", () => {
    // Pinned before the earlier answers existed: a point with none gets this prompt byte for byte.
    const PINNED = [
      '6068a1a708490087c1f34f59a1ea8e2ab8f2c11df35b8bf56c212114aa3f0d0a',
      '897fbe09294769497d37909672121f78f6cbbef90da00b38f90933ad1c570376',
      '38a9c306021d3531ca4b213ab69451175ec605f379e8e9402d29e7bdc81dc03e',
    ];
    s.points.forEach((pt, i) => {
      const args = [s, fx.habit(pt.habit), pt, answer, recent, pt.notices.map((_, j) => j === 1)] as const;
      expect(sha(readAnswerPrompt(...args)), `point ${i}`).toBe(PINNED[i]);
      expect(sha(readAnswerPrompt(...args, [])), `point ${i}, no earlier point`).toBe(PINNED[i]);
      // An earlier point with no typed answer adds nothing.
      expect(sha(readAnswerPrompt(...args, [{ point: 0, answers: [] }])), `point ${i}, an earlier point with no answer`).toBe(PINNED[i]);
    });
  });

  test('the earlier answers go ahead of the recent turns, labelled by point, with the rule to quote them', () => {
    const p = readAnswerPrompt(s, card, s.points[2], answer, recent, none(s.points[2]), [
      { point: 0, answers: ['Support and finance.'] },
      { point: 1, answers: ['It is the quarter.', 'Dana\'s target,\nnot Northwind\'s.'] },
    ]);
    expect(conversationOf(p.user)).toBe([HEAD, 'Point 1: Support and finance.', "Point 2: It is the quarter. / Dana's target, not Northwind's.", ...recent].join('\n'));
    expect(p.system).toContain(`\n- ${RULE}\n`);
    expect(readAnswerPrompt(s, card, point, answer, recent, none(point)).system).not.toContain(RULE);
  });

  test('the earlier answers never push the prompt past its slots', () => {
    // Six points: the sixth is read with five earlier points, each with three answers at the longest the box allows.
    const longest = (i: number) => `${i} ${'w'.repeat(MAX_ANSWER_CHARS - 2)}`;
    const earlier = [0, 1, 2, 3, 4].map((point) => ({ point, answers: [longest(1), longest(2), longest(3)] }));
    const own = ownScenario();
    for (const [sc, pt] of [[s, s.points[2]], [s, point], [own, own.points[0]]] as const) {
      // Recent turns that leave more than half the slot free: the block takes its whole half.
      const fewRecent = lines(10);
      const args = [sc, fx.habit(pt.habit), pt, 'a'.repeat(MAX_ANSWER_CHARS), fewRecent, none(pt)] as const;
      let p = readAnswerPrompt(...args);
      expect(() => (p = readAnswerPrompt(...args, earlier))).not.toThrow();
      const conv = conversationOf(p.user);
      expect(conv.length).toBeLessThanOrEqual(ROOM);
      const rows = conv.split('\n');
      expect(rows[0]).toBe(HEAD);
      const block = rows.slice(0, 6);
      // The earlier answers take at most half of the slot, each point an equal share of it, every point there.
      expect(block.join('\n').length).toBeLessThanOrEqual(ROOM / 2);
      expect(block.join('\n').length).toBeGreaterThan(ROOM / 2 - 10);
      expect(block.slice(1).map((r) => r.slice(0, 8))).toEqual(['Point 1:', 'Point 2:', 'Point 3:', 'Point 4:', 'Point 5:']);
      expect(new Set(block.slice(1).map((r) => r.length)).size).toBe(1);
      // The recent turns are all there, after the block.
      expect(rows.slice(6)).toEqual(fewRecent);
      expect(p.system.length).toBeLessThanOrEqual((SLOTS.role + SLOTS.card) * CHARS_PER_TOKEN + 2);
    }
  });

  test('a long answer typed on this point is in the prompt exactly as it was before earlier answers existed', () => {
    const longest = (i: number) => `${i} ${'w'.repeat(MAX_ANSWER_CHARS - 2)}`;
    const earlier = [0, 1, 2, 3, 4].map((point) => ({ point, answers: [longest(1)] }));
    for (const size of [1190, 1300, 1500, 2000]) {
      const here = ['mentor: Who besides Dana?', `learner: ${'h'.repeat(Math.min(size, MAX_ANSWER_CHARS))}`, 'mentor: What would finance say?'];
      const args = [s, card, point, answer, here, none(point)] as const;
      const before = conversationOf(readAnswerPrompt(...args).user);
      const after = conversationOf(readAnswerPrompt(...args, earlier).user);
      // This point's own turns are cut exactly as they were with no earlier answers; the block, if any, sits ahead of them.
      expect(after.endsWith(before)).toBe(true);
      expect(after.length).toBeLessThanOrEqual(ROOM);
      expect(before).toBe(here.join('\n'));
    }
  });

  test('the earlier block shrinks to what is left and is left out when nothing is', () => {
    const earlier = [0, 1, 2].map((point) => ({ point, answers: [`${point} ${'w'.repeat(MAX_ANSWER_CHARS - 2)}`] }));
    // About 1,800 characters of this point's turns: the block gets the 600 or so left, an equal share per point.
    const some = lines(22);
    const p = readAnswerPrompt(s, card, point, answer, some, none(point), earlier);
    const conv = conversationOf(p.user);
    const rows = conv.split('\n');
    expect(rows[0]).toBe(HEAD);
    const block = rows.slice(0, 4).join('\n');
    expect(rows.slice(4)).toEqual(some);
    expect(block.length).toBeLessThanOrEqual(ROOM - some.join('\n').length - 1);
    expect(block.length).toBeGreaterThan(ROOM - some.join('\n').length - 10);
    expect(new Set(rows.slice(1, 4).map((r) => r.length)).size).toBe(1);
    expect(p.system).toContain(RULE);
    // This point's turns fill the slot: no block, no heading, no rule, the prompt as it was with no earlier answers.
    const full = lines(100);
    const q = readAnswerPrompt(s, card, point, answer, full, none(point), earlier);
    expect(q).toEqual(readAnswerPrompt(s, card, point, answer, full, none(point)));
    expect(q.user).not.toContain(HEAD);
  });

  test('with earlier answers, the reader judges this answer first, and the rules on shown and on quotes say the one case', () => {
    const earlier = [{ point: 0, answers: ['Support and finance.'] }];
    const press = s.points[2];
    const p = readAnswerPrompt(s, fx.habit(press.habit), press, answer, recent, none(press), earlier);
    const sys = p.system.split('\n');
    expect(sys).toContain('- "specifics" has exactly one entry per listed notice, in the order listed. "shown" is true only if the answer shows that notice in any wording, or in the one case about the earlier answers given below.');
    expect(sys).toContain('- Each "quote" is copied word for word from the learner\'s answers at this point, at least three words, or the whole answer if it is shorter than six words. Only in the one case about the earlier answers given below is it copied from those earlier answers. Use an empty quote when "shown" is false.');
    expect(sys).toContain(`- ${RULE}`);
    expect(RULE).toBe('Judge this answer first. Where this answer states a notice, quote this answer\'s words. Only for a notice this answer does not state, and that the learner already stated in the earlier answers above, mark it shown and quote those earlier words.');
    expect(sys).toContain('- One notice is marked "(follow-up)": it decides whether the mentor asks one more question. Judge it with the same care, and on its own: true only if the answer itself states that idea, or in the one case about the earlier answers given above. Showing the key notice does not show it.');
    // The carried line follows the quote rule.
    expect(sys.indexOf(`- ${RULE}`)).toBe(sys.findIndex((l) => l.startsWith('- Each "quote"')) + 1);
    // Pinned: the whole prompt with earlier answers.
    expect(sha(p)).toBe('697678d38edf2d7cfa05a627a89664d6710e74a4bf3398890bc178da4742eac2');
  });
});

describe('the read and the acknowledgement on a point where less is the call', () => {
  const lessPoint: Point = {
    ...point,
    depth: {
      level: 'concede', statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false, tags: [],
      instead: 'sign', insteadSays: 'Signs as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise it at renewal',
    },
  };
  const statement = card.criteria.find((c) => c.id === point.target)!.statement;
  const WHOLE_RULE = '- The last notice is marked "(the whole habit)": true if the answer does this habit here or says it would do it here, whatever it decides about how far to take it.';

  test('the reader is told that saying one would do the habit here counts as the whole habit', () => {
    const p = readAnswerPrompt(s, card, lessPoint, answer, [], none(point));
    const rule = p.system.split('\n').find((l) => l.includes('(the whole habit)'))!;
    expect(rule).toBe(WHOLE_RULE);
    // An answer that says it would do the habit counts, and so does one that does it: both words are in the rule, and the old
    // narrowing to "itself" is not.
    expect(rule).toContain('says it would do it here');
    expect(rule).toContain('does this habit here');
    expect(rule).not.toContain('itself');
  });

  test('the reader is given the whole habit as one more entry after the notices, with its rule', () => {
    const p = readAnswerPrompt(s, card, lessPoint, answer, [], none(point));
    expect(p.user).toContain(`3. ${point.notices[2].text}\n4 (the whole habit). ${statement}\n`);
    expect(p.system).toContain(WHOLE_RULE);
    // Once found, it is marked as any notice already found is, and its rule is not given.
    const held = readAnswerPrompt(s, card, lessPoint, answer, [], none(point), [], { wholeFound: true });
    expect(held.user).toContain(`4 (already found). ${statement}`);
    expect(held.system).not.toContain(WHOLE_RULE);
    expect(held.system).toContain('- Do not judge notices marked already found');
  });

  describe('where the statement keeps something, doing none of it is one more entry', () => {
    const NONE_ENTRY = 'The answer would do none of it here and let the matter go entirely.';
    const NONE_RULE = '- The entry marked "(doing none of it)" is true only if the answer itself says it would do none of it and let the matter go entirely. An answer that does or asks for any part of it does not show it.';
    const as = (over: Record<string, unknown>): Point => ({ ...lessPoint, depth: { ...lessPoint.depth!, ...over } as Point['depth'] });
    const lightly = { ...point, depth: { level: 'lightly', statement: 'zq91test', when: 'w', call: 'expert', detail: 'expert', placed: false, tags: [], does: 'Asks one question' } as Point['depth'] };
    const KEEPS: [string, Point][] = [['lightly', lightly], ['trade', as({ instead: 'trade' })], ['accept with the mark', as({ instead: 'accept', keepsAnAsk: true })]];
    const NOT: [string, Point][] = [['sign', lessPoint], ['do_not_raise', as({ instead: 'do_not_raise' })], ['accept, no mark', as({ instead: 'accept' })], ['defer', as({ level: 'defer', instead: 'defer' })]];

    test('a point with room carries the entry', () => {
      for (const [name, pt] of KEEPS) {
        expect(readAnswerPrompt(s, card, pt, answer, [], none(point)).user, name).toContain(NONE_ENTRY);
        expect(hasNothingEntry(s, card, pt), name).toBe(true);
      }
    });

    test('a stored point whose reading prompt is at its cap is read without the entry, as before this build', () => {
      const wide = (pt: Point, n: number): Point => ({ ...pt, notices: pt.notices.map((x) => ({ ...x, text: 't'.repeat(n) })) });
      // The habit's criterion is the whole habit's entry; cut at 500 it leaves the point slot the least room.
      const tight = { ...card, criteria: card.criteria.map((c) => ({ ...c, statement: `${'c'.repeat(499)}.` })) };
      // The longest notices at which a point that keeps nothing (sign) still fits the point slot: what the build before this one sent.
      let longest = 0;
      for (let n = 1; n <= 300; n++) {
        try { readAnswerPrompt(s, tight, wide(lessPoint, n), answer, [], none(point)); longest = n; } catch { break; }
      }
      expect(longest, 'the slot has room at some length and not at every length').toBeGreaterThan(0);
      expect(longest).toBeLessThan(300);
      for (const [name, pt] of KEEPS) {
        // At that length the entry would not fit: it is left out, nothing throws, and the prompt is the one a point that keeps nothing gets.
        const stored = wide(pt, longest);
        expect(hasNothingEntry(s, tight, stored), name).toBe(false);
        const p = readAnswerPrompt(s, tight, stored, answer, [], none(point));
        expect(p, name).toEqual(readAnswerPrompt(s, tight, wide(lessPoint, longest), answer, [], none(point)));
        expect(p.user, name).not.toContain(NONE_ENTRY);
        expect(p.system, name).not.toContain(NONE_RULE);
        // Where it fits (a little shorter than the entry's own size), the entry is there.
        expect(hasNothingEntry(s, tight, wide(pt, longest - 60)), name).toBe(true);
      }
    });

    test('it is listed after the notices and before the whole habit, with its rule, and only there', () => {
      for (const [name, pt] of KEEPS) {
        const p = readAnswerPrompt(s, card, pt, answer, [], none(point));
        expect(p.user, name).toContain(`3. ${point.notices[2].text}\n4 (doing none of it). ${NONE_ENTRY}\n5 (the whole habit). ${statement}\n`);
        expect(p.system, name).toContain(NONE_RULE);
        expect(p.system, name).toContain(WHOLE_RULE);
        // Once found it is marked as any entry already found is, and its rule is not given.
        const held = readAnswerPrompt(s, card, pt, answer, [], none(point), [], { nothingFound: true });
        expect(held.user, name).toContain(`4 (already found). ${NONE_ENTRY}`);
        expect(held.system, name).not.toContain(NONE_RULE);
      }
      for (const [name, pt] of NOT) {
        const p = readAnswerPrompt(s, card, pt, answer, [], none(point));
        expect(p.user, name).not.toContain('doing none of it');
        expect(p.user, name).not.toContain(NONE_ENTRY);
        expect(p.system, name).not.toContain(NONE_RULE);
      }
      // A point done in full has neither.
      expect(readAnswerPrompt(s, card, point, answer, [], none(point)).user).not.toContain(NONE_ENTRY);
    });
  });

  test('the reader of the reply to the neutral question is given "holding back" as one more entry', () => {
    const p = readAnswerPrompt(s, card, { ...point, ask: {} }, answer, [], [true, false, false], [], { holdingBack: true });
    expect(p.user).toContain(`3. ${point.notices[2].text}\n4 (holding back). The reply says this point is not worth pressing in full here.\n`);
    expect(p.user).not.toContain('(the whole habit)');
    const RULE = '- The entry marked "(holding back)" is true only if the reply itself says this point is not worth pressing in full here. A reply that hedges, or lists considerations without saying so, does not show it.';
    expect(p.system).toContain(RULE);
    expect(readAnswerPrompt(s, card, { ...point, ask: {} }, answer, [], [true, false, false]).system).not.toContain('(holding back)');
  });

  test('the acknowledgement of a call is told the lines of the "do less" ladder and not the card\'s', () => {
    const levels = LESS_LEVELS.concede;
    for (const rung of ['novice', 'competent', 'expert'] as const) {
      const u = acknowledgePrompt(card, 'q', answer, undefined, { rung, ending: 'unaided', levels }).user;
      expect(u, rung).toContain(`("${levels[rung]}")`);
      for (const line of Object.values(card.levels)) expect(u, rung).not.toContain(line);
    }
    expect(acknowledgePrompt(card, 'q', answer, undefined, { rung: 'competent', ending: 'unaided', levels }).user).toContain(`What the next level up looks like: "${levels.expert}"`);
  });

  test('the acknowledgement of the whole habit is told to say nothing of how far the point should be taken, and only it', () => {
    const LINE = 'Say nothing about how far this point should be taken.';
    const whole = acknowledgePrompt(card, 'q', answer, undefined, undefined, undefined, undefined, true);
    expect(whole.system).toContain(LINE);
    // It has no ladder and asks for no reason: it says what was right, and names no habit.
    expect(whole.system).toContain('Say what the learner got right in their own words. Do not ask a question.');
    expect(whole.system).not.toContain('Then a blank line');
    expect(whole.user).not.toContain('This answer reads as');
    // Everything but that line is the plain acknowledgement.
    expect(whole.system.replace(`\n${LINE}`, '')).toBe(acknowledgePrompt(card, 'q', answer).system);
    expect(whole.user).toBe(acknowledgePrompt(card, 'q', answer).user);
    expect(acknowledgePrompt(card, 'q', answer, undefined, { rung: 'competent', ending: 'unaided' }).system).not.toContain(LINE);
    expect(acknowledgePrompt(card, 'q', answer).system).not.toContain(LINE);
  });
});

// The design session's option (b), 2026-11-26: in a read prompt, the facts the colleague handed over stand in a block of their own, apart
// from the learner's words, with no sentence telling the reader anything. Pinned against the prompts as they stood before (7c29d409).
describe('the facts given stand apart from the learner\'s answer in a read prompt', () => {
  const hash = (t: string) => createHash('sha256').update(t).digest('hex');
  const p0 = s.points[0];
  const card0 = fx.habit(p0.habit);
  const pressPoint = s.points.find((p) => p.press)!;
  const q = `mentor: ${p0.question}`;
  const plain = [q, 'learner: The buyer, mostly.', 'mentor: Who else lives with it?'];
  const facts = [s.facts[0].text, s.facts[1].text];
  const handed = [q, 'learner: The buyer, mostly.', ...facts.map((f) => `colleague: ${f}`), `mentor: ${p0.question}`];
  const earlier = [{ point: 0, answers: ['An earlier answer about the deadline and the quarter end.'] }];
  const no = p0.notices.map(() => false);
  const built = {
    plain: readAnswerPrompt(s, card0, p0, answer, plain, no),
    plainEarlier: readAnswerPrompt(s, card0, p0, answer, plain, no, earlier),
    handed: readAnswerPrompt(s, card0, p0, answer, handed, no),
    handedEarlier: readAnswerPrompt(s, card0, p0, answer, handed, no, earlier),
    pressPlain: readPressReplyPrompt(s, pressPoint, 'Three times the fees.', plain),
    pressHanded: readPressReplyPrompt(s, pressPoint, 'Three times the fees.', handed),
  };
  const handedCases = ['handed', 'handedEarlier', 'pressHanded'] as const;

  test('the labels are plain words', () => {
    expect(FACTS_GIVEN_HEADING).toBe('FACTS GIVEN');
    expect(LEARNERS_ANSWER_HEADING).toBe("THE LEARNER'S ANSWER");
  });

  test('a read prompt with no fact handed over is byte for byte what it was', () => {
    for (const k of ['plain', 'plainEarlier', 'pressPlain'] as const) {
      expect([k, hash(built[k].system), hash(built[k].user)]).toEqual([k, pinFacts[k].system, pinFacts[k].user]);
      expect(built[k].user).not.toContain(FACTS_GIVEN_HEADING);
      expect(built[k].user).not.toContain(LEARNERS_ANSWER_HEADING);
    }
  });

  test('with facts handed over: the two blocks, and the colleague\'s lines only in the facts block', () => {
    for (const k of handedCases) {
      const { user } = built[k];
      const at = user.indexOf(`\n\n${FACTS_GIVEN_HEADING}\n`);
      const answerAt = user.indexOf(`\n\n${LEARNERS_ANSWER_HEADING}\n`);
      expect(at).toBeGreaterThan(0);
      expect(answerAt).toBeGreaterThan(at);
      // The facts block holds the facts, in the order given, and nothing else.
      expect(user.slice(at + FACTS_GIVEN_HEADING.length + 3, answerAt).split('\n')).toEqual(facts);
      // No colleague line is left anywhere, and each fact stands once, in the facts block.
      expect(user.split('\n').some((l) => l.startsWith('colleague:'))).toBe(false);
      for (const f of facts) expect(user.indexOf(f)).toBe(user.lastIndexOf(f));
      // The learner's answer is under its own label, at the end, as LEARNER was.
      expect(user.endsWith(`\n\n${LEARNERS_ANSWER_HEADING}\n${k === 'pressHanded' ? 'Three times the fees.' : answer}`)).toBe(true);
      expect(user).not.toMatch(/\n\nLEARNER\n/);
    }
  });

  test('with facts handed over, nothing else in the prompt moves', () => {
    for (const k of handedCases) {
      const { system, user } = built[k];
      expect([k, hash(system)]).toEqual([k, pinFacts[k].system]);
      // Take the facts block out and put the old label back: what is left is the old prompt without its colleague lines.
      const at = user.indexOf(`\n\n${FACTS_GIVEN_HEADING}\n`);
      const answerAt = user.indexOf(`\n\n${LEARNERS_ANSWER_HEADING}\n`);
      const back = `${user.slice(0, at)}\n\nLEARNER\n${user.slice(answerAt + LEARNERS_ANSWER_HEADING.length + 3)}`;
      expect([k, hash(back)]).toEqual([k, pinFacts[k].userWithoutColleague]);
    }
  });
});
