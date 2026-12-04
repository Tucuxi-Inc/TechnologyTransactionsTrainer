import type { OwnBlock, Scenario } from '@/content/schema';
import { namesRung } from '@/engine/own/rung-words';
import type { SessionState, Turn } from '@/engine/session';

/**
 * What the view of a finished own session shows, section by section, in the order it shows them (the order of the keys).
 * Every value is the one stored: the scenario's own block (`own`) and the session's fields, never recomputed and never
 * asked of a model. A section the learner wrote nothing for is null (or empty), and the view says so in its own line.
 * The read-back's table and its read cards are drawn from the session and the cards by the read-back's own component.
 */
export interface FinishedOwn {
  title: string;
  /** The learner's text, as stored. */
  text: string;
  /** The mentor's restatement, as stored. */
  restated: string;
  /** The facts the mentor read in the text, as stored. */
  stated: string[];
  /** The questions raised, each with what the learner said they know, or null for one they would need to find out. */
  raised: { question: string; known: string | null }[];
  /** The questions marked to find out, in the order asked. */
  findOut: string[];
  /** The questions an experienced counsel would ask, each with its question word and its why, as stored. */
  counsel: OwnBlock['counsel'];
  /** The advice as written (the last draft); null when none was. */
  advice: string | null;
  /** The mentor's notes on the advice, at most two. */
  notes: string[];
  hypothetical: string;
  /** The learner's reply to the hypothetical; null when none was written. */
  reply: string | null;
  /** The mentor's note on the reply; null when there is none. */
  replyNote: string | null;
  /** The read-back's narrative; null when none is stored. */
  narrative: string | null;
  /**
   * Each point's stored turns in order, for the view that has no cards to draw the read-back from: the learner's words
   * whole, the mentor's lines without any sentence that names a rung (a line with none left is dropped).
   */
  points: { role: 'mentor' | 'learner'; kind?: Turn['kind']; text: string }[][];
}

/** A text cut into sentences, each with the space after it, so the pieces put back together are the text. */
const SENTENCES = /[\s\S]*?(?:[.!?]+["'”’)\]]*(?:\s+|$)|$)/g;

/**
 * The text in pieces that put back together give it back, character for character: a piece ends at a `.`, `?` or `!` (and any
 * closing quote or bracket after it) that is followed by white space or the end, and keeps that white space. A stop inside a
 * word or number ("e.g.", "4.2", "Inc.x") is not an end.
 */
export const splitSentences = (text: string): string[] => text.match(SENTENCES)?.filter((p) => p !== '') ?? [];

/**
 * A line the mentor wrote, as it may be shown: every sentence that names a rung (`namesRung`) left out and the rest as
 * it was said; null when no sentence is left. A line with no such sentence is returned exactly as stored. The learner's
 * own words never pass through here, and nothing is added to say that a sentence was left out.
 */
export function withoutRungSentences(text: string): string | null {
  // A line that names no rung is shown as stored: not split at all.
  if (!namesRung(text)) return text;
  const rest = splitSentences(text).filter((p) => !namesRung(p)).join('').trim();
  // Whatever the punctuation, a rung is never shown: if the cut left one (it spanned two pieces), the line is not shown.
  return rest === '' || namesRung(rest) ? null : rest;
}

/**
 * The session with the mentor's stored lines that the read-back draws by itself (its narrative, and each point's
 * acknowledgement under "Where it showed") passed through `withoutRungSentences`; a line with nothing left is dropped.
 * Nothing else is changed. The read-back's component is given this and never the session as stored.
 */
export function withoutRungs(session: SessionState): SessionState {
  const narrative = session.narrative == null ? session.narrative : withoutRungSentences(session.narrative);
  return {
    ...session,
    ...(session.narrative === undefined ? {} : { narrative }),
    points: session.points.map((p) => ({
      ...p,
      turns: p.turns.flatMap((t) => {
        if (t.role !== 'mentor' || t.kind !== 'acknowledge') return [t];
        const text = withoutRungSentences(t.text);
        return text === null ? [] : [{ ...t, text }];
      }),
    })),
  };
}

/** Everything a finished session on the learner's own scenario ended with, as stored. Throws on another kind of scenario, or on a session that is not done. */
export function finishedOwn(scenario: Scenario, session: SessionState): FinishedOwn {
  if (scenario.source !== 'own' || !scenario.own) throw new Error(`Scenario ${scenario.id} is not the learner's own, so it has no finished own session to show.`);
  if (session.stage !== 'done') throw new Error(`Session ${session.id} is at ${session.stage}, not done, so it is not shown as finished.`);
  const own = scenario.own;
  const written = (s: string | null): string | null => (s === null || s.trim() === '' ? null : s);
  return {
    title: scenario.title,
    text: own.text,
    restated: own.restated,
    stated: own.stated,
    raised: session.asked.map((a) => ({ question: a.question, known: a.findOut ? null : a.reply })),
    findOut: session.asked.filter((a) => a.findOut).map((a) => a.question),
    counsel: own.counsel,
    advice: written(session.draft),
    notes: session.notes.flatMap((n) => withoutRungSentences(n) ?? []),
    hypothetical: own.hypothetical,
    reply: written(session.variantReply),
    replyNote: session.variantNote === null ? null : withoutRungSentences(session.variantNote),
    narrative: session.narrative == null ? null : withoutRungSentences(session.narrative),
    points: session.points.map((p) =>
      p.turns.flatMap((t): FinishedOwn['points'][number] => {
        if (t.role === 'learner') return [{ role: 'learner', kind: t.kind, text: t.text }];
        if (t.role !== 'mentor') return [];
        const text = withoutRungSentences(t.text);
        return text === null ? [] : [{ role: 'mentor', kind: t.kind, text }];
      }),
    ),
  };
}
