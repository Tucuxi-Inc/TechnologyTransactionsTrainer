// What the finished view of an own session shows, worked out from the scenario and the session with no React in it.
import { ownAt, ownScenario } from '@/engine/own/own-test-kit';
import { namesRung } from '@/engine/own/rung-words';
import { finishedOwn, splitSentences, withoutRungs, withoutRungSentences } from './finished';
import { testContent } from '@/test-content';
import type { SessionState } from '@/engine/session';

const done = (over: Partial<SessionState> = {}): SessionState => ({
  ...ownAt('reflect'),
  stage: 'done',
  asked: [
    { question: 'Who signed?', fact: null, reply: 'The sales lead.' },
    { question: 'When is the close?', fact: null, reply: '', findOut: true },
  ],
  draft: 'My advice.',
  notes: ['One note.', 'Two notes.'],
  variantReply: 'My reply.',
  variantNote: 'A note on the reply.',
  narrative: 'The narrative.',
  ...over,
});

test('it gives each section its stored text, in the order the view shows them', () => {
  const s = ownScenario();
  const f = finishedOwn(s, done());
  expect(f).toEqual({
    title: s.title,
    text: s.own!.text,
    restated: s.own!.restated,
    stated: s.own!.stated,
    raised: [
      { question: 'Who signed?', known: 'The sales lead.' },
      { question: 'When is the close?', known: null },
    ],
    findOut: ['When is the close?'],
    counsel: s.own!.counsel,
    advice: 'My advice.',
    notes: ['One note.', 'Two notes.'],
    hypothetical: s.own!.hypothetical,
    reply: 'My reply.',
    replyNote: 'A note on the reply.',
    narrative: 'The narrative.',
    // Each point's stored turns, as they were said (none of these lines names a rung).
    points: done().points.map((p) => p.turns.map((t) => ({ role: t.role, kind: t.kind, text: t.text }))),
  });
  // The order is the order of the keys the view reads.
  expect(Object.keys(f)).toEqual(['title', 'text', 'restated', 'stated', 'raised', 'findOut', 'counsel', 'advice', 'notes', 'hypothetical', 'reply', 'replyNote', 'narrative', 'points']);
});

describe('a mentor\'s line that names a rung', () => {
  const KEPT = 'You named who carries the exit.';
  const RUNG = 'Your answer reads as Competent.';

  test('is shown as stored when no sentence names one, and without the sentence that does', () => {
    expect(withoutRungSentences(KEPT)).toBe(KEPT);
    // Spacing and line breaks of a line that needs no cutting are untouched.
    expect(withoutRungSentences(`  ${KEPT}\n\nAnd more.  `)).toBe(`  ${KEPT}\n\nAnd more.  `);
    expect(withoutRungSentences(`${KEPT} ${RUNG}`)).toBe(KEPT);
    expect(withoutRungSentences(`${RUNG} ${KEPT}`)).toBe(KEPT);
    expect(withoutRungSentences(`First. ${RUNG} Last one.`)).toBe('First. Last one.');
  });

  test('a full stop that is not the end of a sentence loses nothing and hides nothing', () => {
    // The start of the line is kept, not skipped.
    expect(withoutRungSentences(`We use e.g. Stripe. ${RUNG}`)).toBe('We use e.g. Stripe.');
    // A line with no such sentence is returned exactly as stored, "e.g." and all.
    expect(withoutRungSentences('We use e.g. Stripe.  And Inc.x is fine. Section 4.2 is key.')).toBe('We use e.g. Stripe.  And Inc.x is fine. Section 4.2 is key.');
    expect(withoutRungSentences('Section 4.2 is key. Fine.')).toBe('Section 4.2 is key. Fine.');
    expect(withoutRungSentences('Section 4.2 is key. Your answer is Novice.')).toBe('Section 4.2 is key.');
    // A rung sentence with a stop inside it is never shown: what is left is never one that names a rung.
    const leak = withoutRungSentences('Your answer reads as Competent e.g. here.');
    expect(leak === null || !namesRung(leak)).toBe(true);
    expect(leak ?? '').not.toContain('Competent');
  });

  test('a quoted sentence, a line with no closing stop, and line breaks', () => {
    const quoted = withoutRungSentences(`She said "${RUNG}" Then she left.`);
    expect(quoted).toBe('Then she left.');
    expect(withoutRungSentences('Fine work. Your answer reads as Competent')).toBe('Fine work.');
    expect(withoutRungSentences('Your answer reads as Competent')).toBeNull();
    expect(withoutRungSentences(`One.\n\n${RUNG}\nTwo.`)).toBe('One.\n\nTwo.');
  });

  test('the pieces put back are the line, and nothing the cut returns names a rung', () => {
    const lines = [
      '', ' ', '.', 'No stop', 'e.g. x', 'e.g.', '4.2', 'Section 4.2 is key. Fine.', 'Inc.x. Y', '"Quoted." Next', 'A?! B', 'A... B', '\n\nA.\n B ',
      `We use e.g. Stripe. ${RUNG}`, `${RUNG} e.g. here.`, 'Your answer reads as Competent e.g. here.', 'Your answer reads as Competent', `x. ${RUNG} y e.g. z. ${RUNG}`,
      'It sits at the Novice end', `Mixed 4.2 and ${RUNG.replace('.', '')}. Next.`, 'Competent at most. Because 3.5 is low. Placed at Expert',
    ];
    for (const line of lines) {
      expect(splitSentences(line).join(''), JSON.stringify(line)).toBe(line);
      const shown = withoutRungSentences(line);
      expect(shown === null || !namesRung(shown), JSON.stringify(line)).toBe(true);
      // A line that names no rung is returned exactly as stored.
      if (!namesRung(line)) expect(shown).toBe(line);
    }
  });

  test('is not shown at all when only such a sentence is left', () => {
    expect(withoutRungSentences(RUNG)).toBeNull();
    expect(withoutRungSentences(`${RUNG} It sits at the Novice end.`)).toBeNull();
  });

  test('the learner\'s words are never cut, in any field', () => {
    const own = ownScenario();
    const f = finishedOwn(
      own,
      done({
        draft: `My advice ${RUNG}`,
        variantReply: `My reply ${RUNG}`,
        asked: [{ question: `A question ${RUNG}`, fact: null, reply: `Known ${RUNG}` }],
      }),
    );
    expect(f.advice).toBe(`My advice ${RUNG}`);
    expect(f.reply).toBe(`My reply ${RUNG}`);
    expect(f.raised).toEqual([{ question: `A question ${RUNG}`, known: `Known ${RUNG}` }]);
  });

  test('finishedOwn cuts it from the notes, the note on the reply, the narrative and every turn of a point', () => {
    const base = done({ notes: [`One note. ${RUNG}`, RUNG], variantNote: `${RUNG} A note on the reply.`, narrative: `The narrative. ${RUNG}` });
    const points = base.points.map((p, i) =>
      i === 0 ? { ...p, turns: [...p.turns, { role: 'mentor' as const, text: `Kept. ${RUNG}`, kind: 'nudge' as const }, { role: 'mentor' as const, text: RUNG, kind: 'nudge' as const }] } : p,
    );
    const f = finishedOwn(ownScenario(), { ...base, points });
    expect(f.notes).toEqual(['One note.']);
    expect(f.replyNote).toBe('A note on the reply.');
    expect(f.narrative).toBe('The narrative.');
    expect(f.points[0].slice(-1)).toEqual([{ role: 'mentor', kind: 'nudge', text: 'Kept.' }]);
    expect(f.points.flat().some((t) => t.text.includes('Competent'))).toBe(false);
    // A note with nothing left stays null, never an empty string.
    expect(finishedOwn(ownScenario(), done({ variantNote: RUNG })).replyNote).toBeNull();
  });

  test('withoutRungs gives the read-back a session with only its own two kinds of line cut', () => {
    const base = done({ narrative: `The narrative. ${RUNG}` });
    const turns = [
      { role: 'mentor' as const, text: `${KEPT} ${RUNG}`, kind: 'acknowledge' as const },
      { role: 'mentor' as const, text: RUNG, kind: 'acknowledge' as const },
      { role: 'learner' as const, text: `Mine ${RUNG}` },
    ];
    const cut = withoutRungs({ ...base, points: [{ ...base.points[0], turns }, ...base.points.slice(1)] });
    expect(cut.narrative).toBe('The narrative.');
    expect(cut.points[0].turns).toEqual([
      { role: 'mentor', text: KEPT, kind: 'acknowledge' },
      { role: 'learner', text: `Mine ${RUNG}` },
    ]);
    expect(cut.points.slice(1)).toEqual(base.points.slice(1));
    expect(withoutRungs({ ...base, narrative: undefined }).narrative).toBeUndefined();
  });
});

test('what was never written is null, never an empty string or a made-up line', () => {
  const f = finishedOwn(ownScenario(), done({ draft: null, notes: [], variantReply: null, variantNote: null, narrative: undefined, asked: [] }));
  expect(f).toMatchObject({ advice: null, notes: [], reply: null, replyNote: null, narrative: null, raised: [], findOut: [] });
  expect(finishedOwn(ownScenario(), done({ narrative: null })).narrative).toBeNull();
  expect(finishedOwn(ownScenario(), done({ draft: '  \n' })).advice).toBeNull();
});

test('it throws on a scenario that is not the learner\'s own, and on a session that is not done', () => {
  const written = testContent().scenario('friday-signature');
  expect(() => finishedOwn(written, done())).toThrow();
  expect(() => finishedOwn(ownScenario(), ownAt('reflect'))).toThrow();
  expect(() => finishedOwn(ownScenario(), { ...done(), stage: 'advise' })).toThrow();
});
