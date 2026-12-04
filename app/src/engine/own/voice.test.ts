// The prompts of a session that is not the learner's own are kept byte for byte by the own-session voice: one
// written-scenario prompt of each kind, hashed before the own voice existed.
import { createHash } from 'node:crypto';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { followUpPrompt } from '@/engine/followup';
import { acknowledgePrompt, draftNotePrompt, readAnswerPrompt, sessionNarrativePrompt, variantPrompt, VOICE_OWN_RULES } from '@/engine/prompts';
import { testContent } from '@/test-content';

const content = testContent();

/** One written-scenario prompt of each kind, as a session that is not own sends it. */
function writtenPrompts(): Record<string, { system: string; user: string }> {
  const s = writtenScenario();
  const c = content.withScenarios([s]);
  const p = s.points[0];
  const card = c.habit(p.habit);
  const crit = card.criteria.find((x) => x.id === p.target)!;
  const seed = c.scenario('friday-signature');
  const pressed = seed.points.find((x) => x.press)!;
  const ask = (say: 'nudge' | 'smaller', gap: 'none' | 'misconception') =>
    followUpPrompt({ s, card, point: p, say, line: say === 'nudge' ? crit.nudge : crit.smaller_steps[0], gap, answer: 'We could say no.', recent: ['mentor: A question?', 'learner: An answer.'], level: 'guided' });
  return {
    read: readAnswerPrompt(s, card, p, 'Support takes the first call.', ['mentor: Q?'], p.notices.map(() => false)),
    ack: acknowledgePrompt(card, 'Support takes the first', 'Support takes the first call.'),
    ackLadder: acknowledgePrompt(card, 'Support takes', 'Support takes the first call.', undefined, { rung: 'competent', ending: 'with_help' }),
    ackPress: acknowledgePrompt(c.habit(pressed.habit), 'a stated cap', 'A stated cap.', pressed),
    nudge: ask('nudge', 'none'),
    smaller: ask('smaller', 'none'),
    misconception: ask('nudge', 'misconception'),
    narrative: sessionNarrativePrompt([{ habit: 'Who else is affected', ending: 'with_help', rung: 'competent', found: ['Named support'], open: [] }]),
    draftNote: draftNotePrompt(s, 'Hi Dana.', s.facts.slice(0, 2)),
    variant: variantPrompt(s, 'It still holds.'),
  };
}

const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

/** Hashed from the code at 4bdc12c, before the own-session voice. The draft note and the changed-fact note were re-hashed when their prompts gained a line (rulings P-7, P-8); the changed-fact note once more when it dropped the voice's rule to ask a question at a time (fix round 1), and again
 * when it dropped the line against an opening verdict, which it asks for (fix wave after the paid-run range review). The draft note was re-hashed once more when it gained the three things it coaches on (the mentor-moves build, Task 3), and again when the lines became statements in a list (its fix round 1), and once more when the lead's word "waffling" replaced "hedging" in the first line (Task 9). The misconception
 * follow-up was re-hashed when a misconception began to be followed by the fact question and then whether it matters (the
 * mentor-moves build, Task 1), and again when those two questions were given their own instructions (its fix round 1). */
// Re-hashed once more when the voice's first rule stopped asking the model to name the habit and the acknowledgement's own
// instruction lost "and name the habit" (Task 11): the five prompts that carry that rule (ack, ackLadder, ackPress, draftNote,
// variant) moved; the read, the two follow-ups, the misconception follow-up and the narrative did not.
// The changed-fact note was re-hashed once more when its role line stopped naming an answer key (hands-on finding (m)): only that
// line changed, as followup.test.ts's recorded text shows; no other prompt moved.
const BEFORE = {
  read: 'd896c863c75ca8db', ack: '35ced5ba577f7da3', ackLadder: 'd95394216c991e46', ackPress: '7ef8be784c094fe6',
  nudge: 'cd84c9dd50836617', smaller: '34f224798b2cc1ee', misconception: '9e804130bc353227', narrative: '806add9e898d6acd',
  draftNote: '32e7a99e05748090', variant: 'f6ffd92b2a0f1756',
};

test('sessions that are not own keep their prompts byte for byte: one written-scenario prompt of each kind', () => {
  // The misconception case's card has misconceptions, so the block an own session leaves out is in the hash.
  expect(writtenPrompts().misconception.system).toContain('Misconceptions the answer may rest on:');
  expect(writtenPrompts().misconception.system).toContain('State no law and correct nothing.');
  expect(Object.fromEntries(Object.entries(writtenPrompts()).map(([k, v]) => [k, hash(v)]))).toEqual(BEFORE);
});

test('the own-session voice holds none of the lines that ask what was right, and no rule to ask a question', () => {
  expect(VOICE_OWN_RULES).not.toMatch(/was right|got right|is right|correct it|call an answer right|partial|one question at a time/i);
  expect(VOICE_OWN_RULES).toContain('Never use the words "wrong" or "incorrect".');
});
