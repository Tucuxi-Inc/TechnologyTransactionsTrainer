// The device's check that model text shown to the learner is written in the Latin alphabet (the design session, 2026-11-27): some
// models now and then glue a token of another script into an English sentence ("our tech팀", "межdependent"). A leaf: it imports
// nothing, so every checking path can use it without a cycle.

/**
 * The punctuation and symbols beyond ASCII that the app's own texts use: documentation, held character for character by a test. The
 * check never reads it: none of these is a letter, and only a letter can be refused, so each passes by the rule itself. A letter put on
 * the list stops this module from loading.
 */
export const ALLOWED_SYMBOLS: readonly string[] = [
  // quotation marks and the prime
  '‘', '’', '“', '”', '„', '«', '»', '′',
  // hyphens and dashes
  '‐', '‑', '‒', '–', '—', '―',
  // the ellipsis, the middle dot, the bullet, the section sign, the full-width question mark
  '…', '·', '•', '§', '？',
  // currency: euro, pound, yen
  '€', '£', '¥',
];

for (const ch of ALLOWED_SYMBOLS) {
  if (/\p{L}/u.test(ch)) throw new Error(`script-check: the allow-list holds a letter (U+${ch.codePointAt(0)!.toString(16)}); it may hold only punctuation and symbols`);
}

/**
 * A letter of another script: a letter (Unicode category L) whose script is neither Latin nor Common. Common letters (ʼ U+02BC,
 * ʻ U+02BB as in Oʻahu, µ U+00B5, ℓ U+2113) belong to no script, so they are not another one. Digits, punctuation and symbols are never
 * letters. The one test, shared by the check (`OTHER_SCRIPT_RUN`) and the stream hold (`scriptHeldStream`).
 */
const OTHER_SCRIPT_LETTER = String.raw`(?![\p{Script=Latin}\p{Script=Common}])\p{L}`;
/** A run of another script: one or more such letters, each with any combining marks after it. */
const OTHER_SCRIPT_RUN = new RegExp(String.raw`(?:${OTHER_SCRIPT_LETTER}\p{M}*)+`, 'gu');
const FIRST_OTHER_LETTER = new RegExp(OTHER_SCRIPT_LETTER, 'u');

/** The letters of a run, combining marks left out. */
const lettersIn = (run: string): number => [...run].filter((ch) => /\p{L}/u.test(ch)).length;

/** What a re-ask tells the model, quoting nothing it wrote. */
export const OTHER_SCRIPT_PROBLEM = 'uses a letter from another script; write every word in English, in the Latin alphabet';

const asList = (x: string | readonly string[] | undefined): readonly string[] => (x === undefined ? [] : typeof x === 'string' ? [x] : x);

/**
 * The runs of another script in `text` that the learner did not write, each once, in the order met. The learner's own words in the
 * session (`learner`: an own scenario's text, their answers and replies) are split into their runs the same way, and a model run passes
 * when it equals a whole run the learner typed, or is a contiguous part of one that is at least two letters long: the mentor may quote
 * "합의" from "계약합의" or "合同" from "我们的合同", but a lone letter taken from a longer run ("的") is refused, and so is a run longer
 * than the learner's ("商業" where the learner typed "商"). With no learner text, every run is refused. Both sides are compared in NFC.
 */
export function otherScriptRuns(text: string, learner?: string | readonly string[]): string[] {
  const typed = asList(learner).flatMap((t) => [...t.normalize('NFC').matchAll(OTHER_SCRIPT_RUN)].map((m) => m[0]));
  const licensed = (run: string) => typed.some((mine) => mine === run || (lettersIn(run) >= 2 && mine.includes(run)));
  const out: string[] = [];
  for (const m of text.normalize('NFC').matchAll(OTHER_SCRIPT_RUN)) {
    const run = m[0];
    if (licensed(run) || out.includes(run)) continue;
    out.push(run);
  }
  return out;
}

/** `OTHER_SCRIPT_PROBLEM` when any of `texts` holds a run of another script the learner did not write; else null. */
export function otherScriptProblem(texts: string | readonly string[], learner?: string | readonly string[]): string | null {
  return asList(texts).some((t) => otherScriptRuns(t, learner).length > 0) ? OTHER_SCRIPT_PROBLEM : null;
}

/** The same as a list, for the checks that gather their problems: `[OTHER_SCRIPT_PROBLEM]` or empty. */
export function otherScriptProblems(texts: string | readonly string[], learner?: string | readonly string[]): string[] {
  const problem = otherScriptProblem(texts, learner);
  return problem === null ? [] : [problem];
}

/** The parts of a session the learner's own words are kept in (engine/session.ts `SessionState`), as this leaf reads them. */
export interface LearnerParts {
  points: readonly { turns: readonly { role: string; text: string }[] }[];
  asked: readonly { question: string; reply: string }[];
  draft: string | null;
  variantReply: string | null;
}

/**
 * The learner's own input in a session, for the check: an own scenario's text as sent, then every answer and reply they typed (each
 * learner turn of each point), their questions in Frame (and on an own scenario what they said they know of each), their draft and
 * their reply to the changed fact. On a written or bundled scenario a question's reply is the scenario's fact, not the learner's, and is
 * left out. `more`: words typed in this exchange that the session does not hold yet (the answer being read).
 */
export function sessionLearnerText(state: LearnerParts, s: { own?: { text: string } }, more: readonly string[] = []): string[] {
  return [
    ...(s.own ? [s.own.text] : []),
    ...state.points.flatMap((p) => p.turns.filter((t) => t.role === 'learner').map((t) => t.text)),
    ...state.asked.flatMap((a) => (s.own ? [a.question, a.reply] : [a.question])),
    ...(state.draft === null ? [] : [state.draft]),
    ...(state.variantReply === null ? [] : [state.variantReply]),
    ...more,
  ];
}

/**
 * A stream's callback: each `delta` is added to what is shown, unless `how.replace` is set, when it replaces all that was shown (the page's
 * streaming text, ui/session/useSession.ts). Only a refused stream is ever replaced (`scriptHeldStream`'s `cutBack`).
 */
export type StreamText = (delta: string, how?: { replace: true }) => void;

/** A sentence's stop, with anything that closes it, followed by white space or the end of the text. */
const SENTENCE_STOP = /[.!?？…]["'”’)\]*_]*(?=\s|$)/g;

/** Where the last finished sentence of `text` ends: 0 when none has. */
function lastSentenceEnd(text: string): number {
  let end = 0;
  for (const m of text.matchAll(SENTENCE_STOP)) end = m.index + m[0].length;
  return end;
}

/**
 * Wraps an `onText` callback so a streamed text stops at its first letter of another script (`OTHER_SCRIPT_LETTER`): each piece passes
 * as it comes, word by word, up to the letter, and nothing from the letter on is ever sent. The whole text is checked when the call ends
 * (and asked for again if refused); this only keeps the learner from reading the run while it streams. A learner's own run stops the
 * stream too: the text then shows whole once it is checked and kept.
 *
 * `cutBack()`, called only when the reply was refused, cuts what was shown back to its last finished sentence (one `replace`), so no
 * fragment such as "…our tech" stays on screen while the re-ask runs; nothing is sent when it already ends at one. Undefined when there is
 * no callback.
 */
export function scriptHeldStream(onText: StreamText | undefined): { onText: (d: string) => void; cutBack: () => void } | undefined {
  if (!onText) return undefined;
  let shown = '';
  let stopped = false;
  const send = (d: string) => {
    if (d === '') return;
    shown += d;
    onText(d);
  };
  return {
    onText: (d) => {
      if (stopped) return;
      const at = d.search(FIRST_OTHER_LETTER);
      if (at < 0) return send(d);
      stopped = true;
      send(d.slice(0, at));
    },
    cutBack: () => {
      stopped = true;
      const end = lastSentenceEnd(shown);
      if (end === shown.length) return;
      shown = shown.slice(0, end);
      onText(shown, { replace: true });
    },
  };
}
