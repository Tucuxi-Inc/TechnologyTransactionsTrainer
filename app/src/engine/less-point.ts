// What a point where an experienced counsel does less than the whole habit says, and whose word each part of it is. The
// call is never a model's to make: it comes from a statement the picker chose by id, and the stored point's depth is built
// here from the plan's target and that statement's prose, never from a reply. Type imports only from the schemas.
import type { Dimension } from '@/content/context-poles';
import type { DepthProse, PointKind } from '@/content/depth';
import type { HabitCard, Point, PointDepth, Rung } from '@/content/schema';
import type { Target } from '@/engine/picker';import type { QuoteSpan } from '@/engine/quote';

type Kind = PointDepth['level'];

/** The reveal's lead, one per kind (draft copy for the lead's review). The lightly lead carries what is still done. */
export const LIGHTLY_LEAD = 'Here an experienced counsel would make a strategic decision to ask for little: {does}';
export const CONCEDE_LEAD =
  'Here an experienced counsel would make a strategic decision to concede this point in order to achieve the overall goals of the business they support, noting what they gave up and why.';
export const GO_AHEAD_LEAD = 'Here an experienced counsel would make a strategic decision to go ahead without this step.';
export const DEFER_LEAD = 'Here an experienced counsel would make a strategic decision to leave this for later.';
export const HOLD_LEAD = 'Here an experienced counsel would not open this point for discussion at all, because any movement on it would cost more than it gains.';
export const ESCALATE_LEAD = 'Here an experienced counsel would not decide this alone. They would name it to the person who owns the risk and keep the work moving.';

export const LESS_LEADS: Record<Kind, string> = {
  lightly: LIGHTLY_LEAD, concede: CONCEDE_LEAD, go_ahead: GO_AHEAD_LEAD, defer: DEFER_LEAD, hold: HOLD_LEAD, escalate: ESCALATE_LEAD,
};

/** The words every lead opens with: a reply's reveal that holds them is writing the app's own sentence. */
export const LEAD_OPENING = 'Here an experienced counsel would';

/**
 * The longest reveal a "do less" point's reply may hold: the reason in this context; the app adds the rest (`lessReveal`). It lives
 * here, in a module that imports nothing at run time, because the review's prompt reads it at load: from generate-checks, which
 * sits on an import cycle with the review, a first load from that side would read it before it was set.
 */
export const LESS_REVEAL_MAX = 300;

/** A data field as the reveal shows it: trimmed, with a full stop when it has no closing `.`, `!` or `?`. */
const sentence = (s: string) => {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};
/** The pronoun "I", alone or as "I'd", "I'm", "I've", "I'll": never lowered. */
const PRONOUN_I = /^I(?:['’](?:d|m|ve|ll))?$/u;
/**
 * A statement's words as they follow a lead's colon (the lightly lead's, and "in full:" in `fullHere`): the first letter is
 * lowered only when the opening word is an ordinary one, so the sentence reads on from the lead: no digit in it ("Q3", "W-2"
 * stay), not the pronoun "I", and either "A" or "An" or a word whose other letters are all lower case ("Only", "Confirms").
 * An acronym ("NDA", "U.S.") keeps its capital. The rule cannot know a name: "Vantrell's draft" is lowered. Only what is
 * drawn: the stored words are not changed.
 */
const afterColon = (s: string) => {
  const t = s.trim();
  const word = t.split(/\s/u)[0];
  const letters = word.match(/\p{L}/gu) ?? [];
  if (!/^\p{Lu}/u.test(word) || /\p{N}/u.test(word) || PRONOUN_I.test(word)) return t;
  const plain = letters.join('');
  const ordinary = plain === 'A' || plain === 'An' || (letters.length > 1 && letters.slice(1).every((c) => /\p{Ll}/u.test(c)));
  return ordinary ? t.charAt(0).toLowerCase() + t.slice(1) : t;
};

/**
 * The reveal of such a point, each part its own line: the kind's lead, then (gone ahead without, deferred) the statement's own
 * text, then the reason in this context (the reply's `reveal`), then the data's field the kind's sentence names. Throws for a
 * point with no depth.
 */
export function lessReveal(spec: Pick<Point, 'reveal' | 'depth'>): string {
  const d = spec.depth;
  if (d === undefined) throw new Error('a point with no depth has no reveal of this kind');
  const reason = spec.reveal.trim();
  switch (d.level) {
    case 'lightly':
      return [LIGHTLY_LEAD.replace('{does}', () => sentence(afterColon(d.does))), reason].join('\n');
    case 'concede':
      return [CONCEDE_LEAD, reason, `What that gives up: ${sentence(d.givesUp)}`, `What to watch for later: ${sentence(d.noteForLater)}`].join('\n');
    case 'go_ahead':
      return [GO_AHEAD_LEAD, sentence(d.when), reason, `What they accept by not doing it: ${sentence(d.givesUp)}`].join('\n');
    case 'defer':
      return [DEFER_LEAD, sentence(d.when), reason, `What would bring it back: ${sentence(d.noteForLater)}`].join('\n');
    case 'hold':
      return [HOLD_LEAD, reason].join('\n');
    case 'escalate':
      return [ESCALATE_LEAD, reason].join('\n');
  }
}

/** The detail a kind's reveal shows, as the source line names it (hold and escalate show none). */
const DETAIL_BY_KIND: Record<Kind, string> = {
  lightly: 'what is still done',
  concede: 'what is given up and what to watch',
  go_ahead: 'what is accepted by not doing it',
  defer: 'what would bring it back',
  hold: '',
  escalate: '',
};

/** The source line's opening when the call is the expert's own (draft copy for the lead's review). */
export const EXPERTS_OWN = "This call is the expert's own.";
/** Said after whose word a statement is when a model matched it to this habit: on the source line, and on the closing line in full. */
export const MODEL_PLACED = 'An AI model matched it to this habit.';
/** W1 (final: the lead marked it "ok" as written, 2026-11-26), said in place of MODEL_PLACED when the expert confirmed the placement. Its text lives here, beside MODEL_PLACED, because the engine writes the source line; ui/copy-batch-4.ts re-exports it so the lead's edits are found there. */
export const MODEL_PLACED_CONFIRMED = 'An AI model matched it to this habit, and the expert confirmed it.';
/** The sentence for a placed statement: W1 where the expert confirmed the placement, else MODEL_PLACED. */
export const placedLine = (d: { placedConfirmed?: true }): string => (d.placedConfirmed === true ? MODEL_PLACED_CONFIRMED : MODEL_PLACED);

/**
 * Whose word each part of such a point is, in one line (draft copy for the lead's review). One function writes it; no screen
 * builds it. A held or escalated point's reveal shows no detail (neither what is given up nor what to watch), so no sentence
 * about whose detail it is is said there.
 */
export function depthSourceLine(d: PointDepth): string {
  const detail = DETAIL_BY_KIND[d.level];
  const showsDetail = d.level !== 'hold' && d.level !== 'escalate';
  let line: string;
  if (d.call === 'confirmed') line = d.reworded ? 'An AI model drafted this; the expert reworded and confirmed it.' : 'An AI model drafted this and the expert confirmed it.';
  else if (d.call === 'model') {
    // A model's call rests only on "lightly" (the schema refuses any other kind), so the detail named here is what is still done.
    line = d.detail === 'expert' && showsDetail
      ? `An AI model drafted this call; ${detail} is the expert's own. The expert has not reviewed the call.`
      : 'An AI model drafted this call. The expert has not reviewed it.';
  } else if (!showsDetail || d.detail === 'expert') line = EXPERTS_OWN;
  else if (d.detail === 'model') line = `${EXPERTS_OWN} An AI model drafted ${detail}.`;
  else line = `${EXPERTS_OWN} An AI model drafted ${detail}, and the expert ${d.detailReworded ? 'reworded and confirmed' : 'confirmed'} it.`;
  return d.placed ? `${line} ${placedLine(d)}` : line;
}

/**
 * What, in a "do less" point's question, hints at how far to take the point: patterns (a space is any run of white space),
 * each matched as whole words, case aside. "concede" and "escalate" take their verb forms, never the nouns "concession" and
 * "escalation", which are ordinary deal language. Short on purpose: what it refuses that it should not is counted in the
 * measured run.
 */
export const TIPS_THE_CALL: readonly string[] = [
  'conced(?:e|es|ed|ing)',
  '(?:let|lets|letting) it go',
  'worth the',
  '(?:hold|holds|holding|held) back',
  'push back at all',
  'sign it as',
  'as sent',
  '(?:go|goes|going|went) ahead without',
  'leave it for later',
  'escalat(?:e|es|ed|ing)',
];

const TIPS = TIPS_THE_CALL.map((p) => new RegExp(`(?<![\\p{L}\\p{N}])${p.split(' ').join('\\s+')}(?![\\p{L}\\p{N}])`, 'iu'));

/** The words of the first of `TIPS_THE_CALL` a text holds, as it holds them; null when it holds none. */
export function tipIn(text: string): string | null {
  for (const re of TIPS) {
    const m = re.exec(text);
    if (m !== null) return m[0];
  }
  return null;
}

/** True when a text holds one of `TIPS_THE_CALL` (`tipIn`). */
export const tipsTheCall = (text: string): boolean => tipIn(text) !== null;

/**
 * A stored point's depth, from the plan's target (the index entry the picker chose: its kind, its id, its tags and whose word
 * it is) and the statement's prose (its words), with the fact of the scenario it turns on when one was asked for. Nothing in
 * it comes from a model's reply. Throws, naming the statement, when the prose lacks a field the kind needs.
 */
export function depthBlockOf(entry: NonNullable<Target['depth']>, prose: DepthProse, fact?: string): PointDepth {
  const need = (k: 'when' | 'does' | 'insteadSays' | 'givesUp' | 'noteForLater'): string => {
    const v = prose[k];
    if (typeof v !== 'string' || v.trim() === '') throw new Error(`the words of the statement "${entry.statement}" hold no ${k}`);
    return v;
  };
  const base = {
    statement: entry.statement,
    when: need('when'),
    call: entry.call,
    detail: entry.detail,
    placed: entry.placed,
    ...(entry.placed && entry.placedConfirmed ? { placedConfirmed: true as const } : {}),
    tags: [...entry.tags],
    ...(entry.reworded ? { reworded: true as const } : {}),
    ...(entry.detailReworded ? { detailReworded: true as const } : {}),
    ...(fact !== undefined ? { fact } : {}),
  };
  // The file's mark that an accepting statement keeps something to do; only a 'concede' point carries it (the schema refuses it elsewhere, and on a move other than accept).
  const keeps = entry.keepsAnAsk === true && entry.level === 'concede' && prose.instead === 'accept' ? { keepsAnAsk: true as const } : {};
  if (entry.level === 'lightly') return { level: 'lightly', ...base, does: need('does') };
  if (prose.instead === undefined) throw new Error(`the words of the statement "${entry.statement}" hold no instead`);
  return { level: entry.level, ...base, instead: prose.instead, insteadSays: need('insteadSays'), givesUp: need('givesUp'), noteForLater: need('noteForLater'), ...keeps };
}

/**
 * The neutral question (the lead's answer 16, draft copy for his review). It is asked after the whole habit is done on a
 * point where less is the call, and now and then on a point pressed in full, in the same words, so being asked signals nothing.
 */
export const WORTH_PRESSING = 'Before going further: how hard is this point worth pressing here, and what makes you say so?';
/** The closing line on a point pressed in full that was asked the neutral question, when no statement in full holds here. */
export const FULL_HERE = 'Here this point was worth pressing in full, as you did.';
/** Said, with no verdict, before the closing line, when the reply said the point was not worth pressing in full. */
export const WEIGHED_HOLDING_BACK = 'You weighed holding back here.';
/** Follows the closing line when the statement it gives as the reason is a model's. */
export const MODEL_REASON = 'An AI model drafted this reason. The expert has not reviewed it.';

/** The first follow-up on a point where less is the call: the device's line about the context, never the card's nudge. */
export const LESS_NUDGE =
  'Before you decide how far to take this, look at where the company stands here. What would pressing this point cost, and what would it get?';
/** The smaller step on such a point when its statement turns on no fact of the context. */
export const LESS_SMALLER = 'What here can be put right later, and what cannot?';
/** The smaller step on such a point, by the fact of the context its statement turns on first (draft copy). */
export const DIMENSION_ASK: Record<Dimension, string> = {
  stakes: 'How much rides on this for the company?',
  complexity: 'How many things here depend on one another?',
  reversibility: 'If this turns out badly, can it be put right later?',
  time: 'How much time does the company have before it must answer?',
  leverage: 'Which side needs this deal more?',
  resources: 'What can the company afford to spend on this, in money and people?',
  relationship: 'Will the company deal with the other side again after this?',
  watching: 'Who is watching what the company does here, and what would they make of it?',
};

const DONE_FULL = ' This answer did the full habit, which is sound work and is placed for that. The top rung here is the judgement ';
/** The one sentence above the ladder on a point where less was the call and the answer did the whole habit, by kind. */
export const ABOVE_LADDER: Record<PointKind, string> = {
  lightly: `The strategic call here was to ask for little.${DONE_FULL}to hold back.`,
  concede: `The strategic call here was to concede this point for the sake of the business's overall goals.${DONE_FULL}not to.`,
  go_ahead: `The strategic call here was to go ahead without this step.${DONE_FULL}not to.`,
  defer: `The strategic call here was to leave this for later.${DONE_FULL}to wait.`,
  hold: `The strategic call here was not to open this point at all.${DONE_FULL}to leave it closed.`,
  escalate: `The strategic call here was to take this to the person who owns the risk and keep the work moving.${DONE_FULL}not to decide it alone.`,
};

/** The third thing a good answer shows on such a point, by kind: the one table the ladder's top line and the top rung's reason both read. */
const THIRD: Record<PointKind, string> = {
  lightly: 'what is given up and what to watch',
  concede: 'what is given up and what to watch',
  go_ahead: 'what is accepted by not doing it',
  defer: 'what would bring it back',
  hold: 'what would change that',
  escalate: 'who owns the risk and what they need in order to decide',
};

const levelsSaying = (third: string): HabitCard['levels'] => ({
  novice: 'Makes the call without the reason in this context.', // approved by the lead, 2026-11-24
  competent: 'Makes the call and gives the reason in this context.',
  expert: `Makes the call, gives the reason in this context, and says ${third}.`,
});
/** The ladder on such a point when the call was found: its top line says the third thing a good answer shows, by kind (D15). */
export const LESS_LEVELS: Record<PointKind, HabitCard['levels']> = {
  lightly: levelsSaying(THIRD.lightly),
  concede: levelsSaying(THIRD.concede),
  go_ahead: levelsSaying(THIRD.go_ahead),
  defer: levelsSaying(THIRD.defer),
  hold: levelsSaying(THIRD.hold),
  escalate: levelsSaying(THIRD.escalate),
};

/**
 * The device's reason for a point of each kind placed Expert and not capped, in the past tense and ending as that kind's
 * Expert ladder line does (all six approved by the lead, 2026-11-24).
 */
export const LESS_EXPERT_REASONS: Record<PointKind, string> = {
  lightly: `This answer made the call, gave the reason in this context, and said ${THIRD.lightly}, so it reads as Expert.`, // approved by the lead, 2026-11-24
  concede: `This answer made the call, gave the reason in this context, and said ${THIRD.concede}, so it reads as Expert.`, // approved by the lead, 2026-11-24
  go_ahead: `This answer made the call, gave the reason in this context, and said ${THIRD.go_ahead}, so it reads as Expert.`, // approved by the lead, 2026-11-24
  defer: `This answer made the call, gave the reason in this context, and said ${THIRD.defer}, so it reads as Expert.`, // approved by the lead, 2026-11-24
  hold: `This answer made the call, gave the reason in this context, and said ${THIRD.hold}, so it reads as Expert.`, // approved by the lead, 2026-11-24
  escalate: `This answer made the call, gave the reason in this context, and said ${THIRD.escalate}, so it reads as Expert.`, // approved by the lead, 2026-11-24
};

/**
 * Where an answer that makes the call sits, the device's and never a model's (D3): the call, the reason and the third all
 * found, Expert; the call and the reason, Competent; otherwise Novice. Called only when the call is found. Nothing is carried
 * onto such a point (`readAnswer`), so every tick here is the learner's words on it.
 */
export function lessPlacement(found: readonly (QuoteSpan | null)[]): Rung {
  if (found[1] == null) return 'novice';
  return found[2] == null ? 'competent' : 'expert';
}

/**
 * The closing line on a point pressed in full that was asked the neutral question (D14): the statement in full that holds
 * here, as the reason, with a closing stop if it has none, its first letter lowered after the colon as the lightly lead's
 * (`afterColon`); the plain line when the point has none.
 */
export function fullHere(spec: Pick<Point, 'ask'>): string {
  const basis = spec.ask?.basis;
  return basis === undefined ? FULL_HERE : `Here this point was worth pressing in full: ${sentence(afterColon(basis.when))}`;
}
