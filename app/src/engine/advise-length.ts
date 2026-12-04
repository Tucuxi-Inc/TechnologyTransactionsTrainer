import { sentencesOf } from '@/engine/generate-checks';

/**
 * How long an Advise reply may run before the device and the mentor say it has. A draft threshold, the lead's to change.
 * No cap rides on it: a long reply is sent exactly as written.
 */
export const ADVISE_LONG = { sentences: 5, chars: 600 } as const;

const LIST_MARK = /^(?:[-*\u2022]|\d+[.)])\s/;

/**
 * How many sentences a learner would count in a reply, line by line. A line that ends in a comma, or has at most two
 * words and no closing `.`, `!` or `?` (a greeting such as "Hi Dana," or a sign-off such as "Thanks," and "Kevin"), is no
 * sentence; a line that opens with a list mark is one sentence whatever its punctuation; every other line is counted by
 * the shared splitter, whose own limits ("Sec.", "approx.") stand.
 */
export function sentencesInReply(draft: string): number {
  let n = 0;
  for (const raw of draft.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    if (LIST_MARK.test(line)) n += 1;
    else if (line.endsWith(',') || (line.split(/\s+/).length <= 2 && !/[.!?]["')\u201d\u2019]*$/.test(line))) continue;
    else n += sentencesOf(line).length;
  }
  return n;
}

/** What made a reply long: sentences win when both hold. */
export type LongBy = 'sentences' | 'chars' | null;

/** The reply's length as the learner sees it counted: sentences, and characters, of the trimmed text. Long when over either. */
export function lengthOf(draft: string): { sentences: number; chars: number; long: boolean; by: LongBy } {
  const sentences = sentencesInReply(draft);
  const chars = draft.trim().length;
  const by: LongBy = sentences > ADVISE_LONG.sentences ? 'sentences' : chars > ADVISE_LONG.chars ? 'chars' : null;
  return { sentences, chars, long: by !== null, by };
}

/** The count under the box, in words; nothing for an empty box. */
export const ADVISE_COUNT = (n: number): string => (n <= 0 ? '' : n === 1 ? '1 sentence' : `${n} sentences`);

/** Said under the box, once, when the reply has run long. Drafts for the lead. */
export const ADVISE_LONG_LINE = 'This has run long. Lead with the answer; a reply like this is usually five sentences or fewer.';
/** Said instead when the reply is long by characters with five sentences or fewer. */
export const ADVISE_LONG_LINE_CHARS = 'This has run long. Lead with the answer and cut what the reader does not need.';

/** The line under the box for what made the reply long; nothing when it is not long. */
export const longLineFor = (by: LongBy): string => (by === 'sentences' ? ADVISE_LONG_LINE : by === 'chars' ? ADVISE_LONG_LINE_CHARS : '');

/** The three things the margin note coaches on, told to the model as a list under the lead line. */
export const ADVISE_COACHES: readonly string[] = [
  'answering the question up front, with as little waffling as possible',
  'saying in business terms what the recommendation means for the reader',
  'owning the recommendation, and not handing the thinking back to the reader',
];

export const ADVISE_COACH_LEAD = 'Coach on whichever of these the draft most lacks, one of them, starting from something specific in the draft:';

/** The lines a margin-note prompt gains for this draft: the lead, the three, and, only for a long draft, the line saying why. */
export function adviseCoaching(draft: string): string[] {
  const { sentences, by } = lengthOf(draft);
  const long =
    by === 'sentences' ? [`The draft runs to ${sentences} sentences. Say plainly that it has run long.`]
    : by === 'chars' ? ['The draft is long for a reply of this kind. Say plainly that it has run long.']
    : [];
  return [ADVISE_COACH_LEAD, ...ADVISE_COACHES.map((c) => `- ${c}`), ...long];
}
