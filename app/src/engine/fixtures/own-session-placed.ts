// An own session as one was stored before the lead's ruling of 2026-11-23 ("No rung, reasoning only"): its reader was
// asked for a placement and its acknowledgement for a sentence on why the answer sits there, and both were kept on the
// point. Nothing removes or rewrites them in a stored session; the display decides by the scenario's source alone.
// Imported by tests only.
import type { Scenario } from '@/content/schema';
import type { PointState, SessionState } from '@/engine/session';

export const PLACED_ANSWERS = ['Support and finance carry the cost after the exit.', 'We could let them out.', 'Yes, if the customer pays the remaining months.'];
export const PLACED_ACKS = ['You named support and finance as the ones who carry the exit.', 'You offered a way out with a condition the customer can meet.'];
/** The sentences stored under the ladder, one per credited point: neither may be shown. */
export const PLACED_REASONS = [
  'This answer sits at Expert because it names who carries the exit before anyone asks.',
  'This answer reads as Competent: it offers a condition once asked, and would move up by saying why.',
];

const whole = (answer: number, text: string) => ({ answer, start: 0, end: text.length, text });

/**
 * The stored session on the own scenario `s`, built over `base`, a session on `s` at the start of `stage` (the own test
 * kit's ownAt): point 1 credited unaided and placed Expert with a sentence; point 2 as `base` has it (at Reflect, shown);
 * point 3 credited after a follow-up and placed Competent with a sentence. At Analyze, point 1 is closed and current.
 */
export function ownSessionPlaced(stage: 'analyse' | 'reflect', s: Scenario, base: SessionState): SessionState {
  const q = (i: number) => ({ role: 'mentor' as const, text: s.points[i].question, kind: 'question' as const });
  const first: PointState = {
    followUps: 0, help: [], outcome: 'unaided', done: true, pending: false,
    turns: [q(0), { role: 'learner', text: PLACED_ANSWERS[0] }, { role: 'mentor', text: PLACED_ACKS[0], kind: 'acknowledge' }],
    read: { found: [whole(0, PLACED_ANSWERS[0])], placement: 'expert', reason: PLACED_REASONS[0], dropped: 0 },
  };
  const st = base;
  if (stage === 'analyse') return { ...st, points: [first, ...st.points.slice(1)], current: 0 };
  return {
    ...st,
    points: [
      first,
      st.points[1],
      {
        followUps: 1, help: ['nudge'], outcome: 'with_help', done: true, pending: false,
        turns: [
          q(2),
          { role: 'learner', text: PLACED_ANSWERS[1] },
          { role: 'mentor', text: 'What would have to be true first?', kind: 'nudge' },
          { role: 'learner', text: PLACED_ANSWERS[2] },
          { role: 'mentor', text: PLACED_ACKS[1], kind: 'acknowledge' },
        ],
        read: { found: [whole(1, PLACED_ANSWERS[2])], placement: 'competent', reason: PLACED_REASONS[1], dropped: 0 },
      },
    ],
  };
}
