import type { Level, Rung, SampleScript, Scenario } from '@/content/schema';
import type { StartingPoint } from '@/store/db';
import { capPlacement } from '@/engine/ladder';
import type { QuoteSpan } from '@/engine/quote';
import type { Help, Outcome, Turn } from '@/engine/session';

/** The terms' version, from the one source of their text (src/legal/terms.ts, M4 Task 7). */
export { TERMS_VERSION } from '@/legal/terms';

export const LEVEL_FOR: Record<StartingPoint, Level> = {
  student: 'guided',
  new_lawyer: 'guided',
  not_lawyer: 'guided',
  practising: 'supported',
};

/** A line of the sample. A learner line chosen as an answer says so: "I'm not sure" is not one. */
type SampleLine = Turn & { answer?: true };

export interface SampleState {
  step: 'question' | 'nudged' | 'smaller' | 'closed';
  lines: SampleLine[];
  followUps: 0 | 1 | 2;
  outcome: Outcome | null;
  /** The chosen button labels that are answers: "I'm not sure" is not one. */
  answers: string[];
  /** Per notice of the sample point: the button's words that showed it, or null. */
  found: (QuoteSpan | null)[];
  /** The script's placement for the hit, already capped by how the sample went. */
  placement: Rung | null;
}

function script(s: Scenario): SampleScript {
  if (!s.sample) throw new Error(`Scenario ${s.id} has no sample script.`);
  return s.sample;
}

const mentor = (text: string, kind?: Turn['kind']): SampleLine => ({ role: 'mentor', text, kind });
const learner = (text: string, answer: boolean): SampleLine => (answer ? { role: 'learner', text, answer: true } : { role: 'learner', text });

/** The reveal and the closing line end the script: shown, and nothing placed. */
function close(state: SampleState, sc: SampleScript, lines: SampleLine[]): SampleState {
  return {
    ...state,
    step: 'closed',
    outcome: 'shown',
    placement: null,
    lines: [...state.lines, ...lines, mentor(sc.reveal, 'reveal'), mentor(sc.closing, 'note')],
  };
}

/** One more follow-up from the mentor; never more than two. */
const oneMore = (n: SampleState['followUps']): SampleState['followUps'] => (n === 0 ? 1 : 2);

function toSmaller(state: SampleState, sc: SampleScript, lines: SampleLine[]): SampleState {
  return { ...state, step: 'smaller', followUps: oneMore(state.followUps), lines: [...state.lines, ...lines, mentor(sc.smaller.question, 'smaller')] };
}

function toNudged(state: SampleState, lines: SampleLine[]): SampleState {
  return { ...state, step: 'nudged', followUps: oneMore(state.followUps), lines: [...state.lines, ...lines] };
}

/**
 * The chosen button as an answer: its label is the whole quote for each notice its script shows,
 * where that notice is not already found. "I'm not sure" is no answer and quotes nothing.
 */
function answered(state: SampleState, picked: { label: string; kind: string; shows: number[] }): SampleState {
  if (picked.kind === 'unsure') return state;
  const answer = state.answers.length;
  const quote: QuoteSpan = { answer, start: 0, end: picked.label.length, text: picked.label };
  const found = state.found.map((f, i) => f ?? (picked.shows.includes(i) ? quote : null));
  return { ...state, answers: [...state.answers, picked.label], found };
}

export function sampleStart(s: Scenario): SampleState {
  const sc = script(s);
  const point = s.points[sc.point];
  return {
    step: 'question',
    lines: [mentor(point.question, 'question')],
    followUps: 0,
    outcome: null,
    answers: [],
    found: point.notices.map(() => null),
    placement: null,
  };
}

/** The answers on offer at a step; none once the script has closed. */
export function sampleAnswers(state: SampleState, s: Scenario): { label: string }[] {
  const sc = script(s);
  if (state.step === 'closed') return [];
  return state.step === 'smaller' ? sc.smaller.answers : sc.answers;
}

export function sampleChoose(state: SampleState, s: Scenario, label: string): SampleState {
  const sc = script(s);
  if (state.step === 'closed') return state;
  const picked = sampleAnswers(state, s).find((a) => a.label === label) as
    | { label: string; kind: 'hit' | 'partial' | 'unsure'; mentor: string; shows: number[]; placement?: Rung }
    | undefined;
  if (!picked) return state;
  const said = [learner(picked.label, picked.kind !== 'unsure'), mentor(picked.mentor, picked.kind === 'hit' ? 'acknowledge' : 'nudge')];
  const next = answered(state, picked);

  if (state.step === 'smaller') return close(next, sc, said);
  if (picked.kind === 'hit') {
    // Found before any follow-up is unaided; after a nudge, with help. The script's placement is capped.
    const outcome: Outcome = state.followUps === 0 ? 'unaided' : 'with_help';
    const placement = capPlacement({ done: true, outcome, followUps: state.followUps }, picked.placement ?? null);
    return { ...next, step: 'closed', outcome, placement, lines: [...state.lines, ...said, mentor(sc.closing, 'note')] };
  }
  if (picked.kind === 'unsure') return toSmaller(next, sc, said);
  // A partial answer gets one nudge; a second partial moves to the smaller question.
  if (state.step === 'question') return toNudged(next, said);
  return toSmaller(next, sc, said);
}

export function sampleHelp(state: SampleState, s: Scenario, help: Help | 'show'): SampleState {
  const sc = script(s);
  if (state.step === 'closed') return state;
  if (help === 'show') return close(state, sc, []);
  if (help === 'smaller') return state.step === 'smaller' ? close(state, sc, []) : toSmaller(state, sc, []);
  // 'nudge': at most two follow-ups, then the reveal; a help button counts as one.
  if (state.step === 'question') return toNudged(state, [mentor(sc.nudge, 'nudge')]);
  if (state.step === 'nudged') return toSmaller(state, sc, []);
  return close(state, sc, []);
}
