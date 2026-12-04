// A leaf: the patterns that say a sentence places something at a rung of the ladder. It imports nothing, so a screen that
// only shows what was stored can ask the same question the stages ask of model text, without reaching their code.
// `stages.ts` re-exports `namesRung` under its own name.

/**
 * A sentence that places the learner's answer, reply or work, or the learner, at a named rung of the ladder (R3). The
 * bare words are prose ("an experienced counsel", "the expert's reasoning", "a competent draft") and are not refused;
 * nor is a rung's name before a noun it describes ("expert level knowledge", "competent hands", "Competent Corp"), nor
 * "ladder of escalation". Where it is doubtful the sentence is refused: a rung shown about the learner's own matter
 * costs more than one more ask. "This is expert work." is praise, not a place on the ladder: the verdict and "wrong"
 * rules deal with it and this one leaves it. Any letter case. A rung's name followed by an apostrophe is a possessive.
 */
const RUNG = "(?:novice|competent|expert)\\b(?!['’])";
/** After a rung's name: the end of the clause, or a word that makes it a place ("level", "rung", "end", "tier", "grade"). */
const ENDS = '(?=\\s*(?:[.,;:!?)\\u2014]|$)|\\s+(?:level|rung|end|tier|grade)\\b)';
/** The end of a sentence. */
const SENTENCE_END = '(?=\\s*(?:[.!?;]|$))';
/** What a sentence speaks of when it places it: the answer, the reply, the advice, the draft, this, that, it. */
const OF_THE_WORK = '(?:answer|reply|advice|draft|response|this|that|it)';
/** The app's own ladder: not "the ladder of escalation". */
const LADDER = "ladder\\b(?!\\s+of\\b)";
const NAMES_A_RUNG = new RegExp(
  [
    `\\breads?\\s+as\\s+${RUNG}`,
    // "at the Expert level", "at Competent"; not "at an expert level of detail"
    `\\bat\\s+(?:the\\s+|an?\\s+)?${RUNG}[\\s-]+level\\b(?!\\s+of\\b)`,
    `\\bat\\s+the\\s+${RUNG}${ENDS}`,
    // "the Competent rung"; "The Competent level."; "Your answer is Competent-level."; "a Novice-level answer"
    `\\b${RUNG}\\s+rungs?\\b`,
    `\\b${RUNG}[\\s-]+level${SENTENCE_END}`,
    `\\b${RUNG}-level\\s+(?:answer|reply|response|work|draft|advice)\\b`,
    // "Novice-grade work", "Expert tier", "the Competent standard"
    `\\b${RUNG}[\\s-]+(?:grade|tier|standard)\\b`,
    '\\bas\\s+a\\s+novice\\b',
    '\\b(?:a\\s+novice|a\\s+competent|an\\s+expert)\\s+answer\\b',
    // "Competent at most"
    `\\b${RUNG}\\s+at\\s+most\\b`,
    // "Between Novice and Competent", "Closer to Expert than Competent"
    `\\bbetween\\s+${RUNG}\\s+and\\s+${RUNG}`,
    `\\b${RUNG}\\s+than\\s+${RUNG}`,
    // "placed at Competent", "sits at the Novice end", "lands on expert"; not "sits in competent hands"
    `\\b(?:placed?|placing|sits?|sitting|lands?|landed|stands?|rated?|ranked?|reach(?:es|ed)?)\\s+(?:(?:it|this|that|the\\s+answer)\\s+)?(?:at|on|in)\\s+(?:the\\s+|an?\\s+)?${RUNG}${ENDS}`,
    `\\b(?:placed?|rated?|ranked?)\\s+(?:it\\s+)?as\\s+${RUNG}${ENDS}`,
    // "I would put this at Competent."
    `\\b(?:put|puts|putting|call|calls|calling|score|scores|scoring)\\s+(?:(?:it|this|that|the\\s+answer)\\s+)?at\\s+${RUNG}${ENDS}`,
    // "Your answer is Novice.", "This answer is competent.", "The reply looks Expert.", "You are a novice."
    `\\b${OF_THE_WORK}\\s+(?:is|was|reads?|looks?|comes\\s+across\\s+as)\\s+(?:an?\\s+)?${RUNG}${SENTENCE_END}`,
    `\\banswer\\s+(?:is|was|reads?|looks?|comes\\s+across\\s+as)\\s+(?:an?\\s+)?${RUNG}${SENTENCE_END}`,
    `\\byou(?:\\s+are|['’]re)\\s+(?:an?\\s+)?${RUNG}${SENTENCE_END}`,
    // The app's ladder: "Novice on the call's ladder", "the top of the ladder, Expert", "on the ladder it reaches Novice"
    `\\b${RUNG}(?:\\W+\\w+){0,3}?\\W+on\\s+(?:the|this|that)\\s+(?:\\w+['’]s\\s+)?${LADDER}`,
    `\\b${LADDER}\\s*[,:]\\s*(?:at\\s+)?${RUNG}`,
    `\\b${LADDER}\\s+(?:it|this|that|the\\s+answer)\\s+(?:reaches|sits|lands|stands|is|reads|comes\\s+across\\s+as)\\s+(?:at\\s+|as\\s+)?${RUNG}`,
    `\\b${LADDER}\\s+(?:at|on)\\s+${RUNG}`,
  ].join('|'),
  'iu',
);

/** Whether a sentence names a rung of the ladder (R3). */
export const namesRung = (text: string): boolean => NAMES_A_RUNG.test(text);
