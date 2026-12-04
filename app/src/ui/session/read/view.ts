import type { PointKind } from '@/content/depth';
import type { Content } from '@/content/load';
import type { Point, Rung, Scenario } from '@/content/schema';
import { AFTER_QUESTION_REASON, capPlacement, type Closing, ending, endingText, fixedReason, isCredited, lessFixedReason, OPEN_TO_PRACTICE, RUNG_NAME, WHOLE_ONLY_REASON, WHOLE_ONLY_TEXT } from '@/engine/ladder';
import { CAP_AFTER_BOTH, CAP_AFTER_HELP, CAP_AFTER_PRESS } from '@/ui/copy-batch-2';
import { NOT_COUNTED_NOTE } from '@/ui/copy-batch-3';
import { depthSourceLine } from '@/engine/less-point';
import { answersOn, isHere, pointOrdinal, type QuoteSpan } from '@/engine/quote';
import { checkedRead, foundCount } from '@/engine/readback';
import { habitNamed } from '@/engine/naming';
import type { SampleState } from '@/engine/sample';
import type { PointState, SessionState } from '@/engine/session';

/**
 * The reason a read shows when the cap, not the answer, set the rung (the proposed rung was lowered): copy batch 2's line for how the
 * point went (B1: after a further question; B2: after the press; B3: both), whatever the model wrote, or WHOLE_ONLY_REASON and
 * AFTER_QUESTION_REASON as they stand. Null when the cap did not lower the rung: the model's reason, or the device's, stands.
 */
export function capReason(point: Closing, proposed: Rung | null): string | null {
  if (proposed === null || capPlacement(point, proposed) === proposed) return null;
  if (point.wholeOnly === true) return WHOLE_ONLY_REASON;
  if (point.wholeAsked === true && point.pressed === true) return AFTER_QUESTION_REASON;
  const e = ending(point);
  if (e === 'with_help') return CAP_AFTER_HELP;
  if (e === 'unaided_pressed') return CAP_AFTER_PRESS;
  if (e === 'with_help_pressed') return CAP_AFTER_BOTH;
  return null;
}

/** A checklist row quotes at most this many characters of a span, cut at a word, then "…". */
export const QUOTE_SHOWN_CHARS = 300;

export interface ReadInput {
  labels: string[]; // the point's notice labels, in notice order
  answers: string[]; // answersOn(point)
  found: (QuoteSpan | null)[];
  closed: boolean;
  credited: boolean; // isCredited: closed (or pressed) with its key notice found
  unread: boolean; // the empty read of a point closed with no answer read: there is no reading to stand by
  shownToYou: boolean; // ended in a reveal
  placement: Rung | null; // already capped
  reason: string | null; // read.reason ?? fixedReason(point)
  acks: string[]; // texts of the point's acknowledge turns
  /** On a point where less is the call: the learner's words that did the whole habit there. Absent or null: none. */
  whole?: { quote: string } | null;
  /** On a point where less is the call: its kind, whether it closed on the whole habit, and whose call it is. Absent or null: not such a point. */
  less?: LessRead | null;
  /** The notice (by index) each label is, where a notice is left out of the read (paid run 3, finding 1). Absent: label i is notice i. */
  notices?: number[];
  /**
   * On a closed point: the labels of the notices left out of the read that may now be named, because the point ended in "Show me" or the
   * learner has every fact the notice rests on. Each is a row of its own with copy batch 3's C3, never in the count. Absent: none.
   */
  notCounted?: string[];
}

/**
 * The labels of the ticks `input` has that the read `before` did not: each label's tick compared with the same notice's in `before`, by
 * the notice's own index (review M1: the input may leave a notice out, so its positions are not the read's).
 */
export function freshLabels(input: ReadInput | null, before: PointState['read'] | undefined): Set<string> {
  if (!input) return new Set();
  return new Set(input.labels.filter((_, k) => input.found[k] && !before?.found[input.notices?.[k] ?? k]));
}

/** What a closed read says of a point where less was the call. */
export interface LessRead {
  level: PointKind;
  /** Closed credited on the whole habit, the call not made. */
  wholeOnly: boolean;
  /** Whose word the call and its detail are: depthSourceLine. */
  source: string;
}

/** The line under a tick carried forward from an earlier point (`point` is its index). */
export const CARRIED_ROW = (point: number): string => `Carried forward: you raised this at the ${pointOrdinal(point)} point.`;

/**
 * A found row carries its number, or, carried forward from an earlier point (`carried`), none: numbers and marks are
 * for words in this point's answers.
 */
export type Row =
  | { kind: 'found'; n: number; label: string; quote: string }
  | { kind: 'found'; n?: undefined; label: string; quote: string; carried: { point: number } }
  | { kind: 'open'; remaining: number } // has no label field at all
  | { kind: 'missed'; label: string; note: 'Not yet' | 'Shown to you' | typeof NOT_COUNTED_NOTE }
  // The whole habit, done where less was the call: a row of its own, outside the count, once the point is closed.
  | { kind: 'whole'; label: typeof WHOLE_ONLY_TEXT; quote: string };

export interface PointView {
  count: string; // "2 of 3 found"
  marks: { answer: number; start: number; end: number; numbers: number[] }[]; // overlapping spans merged
  rows: Row[];
  closed: boolean;
  credited: boolean; // closed with its key notice found; a reveal or a move-on closes with it unfound
  unread: boolean; // nothing was read: no standing line
  placement: Rung | null;
  reason: string | null;
  plural: boolean;
  /** Null while the point is open: nothing says less was the call until it closes. */
  whole: { quote: string } | null;
  less: LessRead | null;
}

/** What a row shows of a span: all of it, or its first QUOTE_SHOWN_CHARS cut at a word, then "…". Always a prefix of the span. */
export function shownQuote(text: string): string {
  if (text.length <= QUOTE_SHOWN_CHARS) return text;
  const head = text.slice(0, QUOTE_SHOWN_CHARS + 1);
  const cut = head.search(/\s\S*$/);
  return `${(cut > 0 ? head.slice(0, cut) : text.slice(0, QUOTE_SHOWN_CHARS)).trimEnd()}…`;
}

export function pointView(input: ReadInput): PointView {
  const { labels, found, closed } = input;
  const spans = labels.map((label, i) => ({ label, span: found[i] ?? null }));
  // Numbers follow the order found: by answer, then by position in it. Only words on this point are numbered.
  const ticked = spans
    .filter((t): t is { label: string; span: QuoteSpan } => isHere(t.span))
    .sort((a, b) => a.span.answer - b.span.answer || a.span.start - b.span.start)
    .map((t, i) => ({ ...t, n: i + 1 }));
  // Carried forward from an earlier point, in notice order, after the numbered ticks.
  const carried = spans.filter((t): t is { label: string; span: QuoteSpan } => t.span !== null && !isHere(t.span));

  const rows: Row[] = [
    ...ticked.map((t): Row => ({ kind: 'found', n: t.n, label: t.label, quote: shownQuote(t.span.text) })),
    ...carried.map((t): Row => ({ kind: 'found', label: t.label, quote: shownQuote(t.span.text), carried: { point: t.span.from! } })),
  ];
  const unfound = labels.filter((_, i) => !found[i]);
  // While the point is open nothing of a "do less" read shows: its row and its closing sections wait for the close.
  const whole = closed ? (input.whole ?? null) : null;
  const less = closed ? (input.less ?? null) : null;
  if (closed) {
    const note = input.shownToYou ? 'Shown to you' : 'Not yet';
    for (const label of unfound) rows.push({ kind: 'missed', label, note });
    // A notice not counted, now nameable: its label, with C3 in place of "Not yet", outside the count (copy batch 3, final).
    for (const label of input.notCounted ?? []) rows.push({ kind: 'missed', label, note: NOT_COUNTED_NOTE });
    // The whole habit is one row more, after the three, and never in the count.
    if (whole) rows.push({ kind: 'whole', label: WHOLE_ONLY_TEXT, quote: shownQuote(whole.quote) });
  } else if (unfound.length > 0) {
    // While the point is open, what is left is a count: its labels would give the answer away.
    rows.push({ kind: 'open', remaining: unfound.length });
  }

  const marks: PointView['marks'] = [];
  for (const t of ticked) {
    const last = marks.at(-1);
    if (last && last.answer === t.span.answer && t.span.start < last.end) {
      last.end = Math.max(last.end, t.span.end);
      last.numbers.push(t.n);
    } else {
      marks.push({ answer: t.span.answer, start: t.span.start, end: t.span.end, numbers: [t.n] });
    }
  }

  return {
    count: foundCount(ticked.length + carried.length, labels.length),
    marks,
    rows,
    closed,
    credited: closed && input.credited,
    unread: input.unread,
    placement: input.placement,
    reason: input.reason,
    plural: input.answers.length > 1,
    whole,
    less,
  };
}

/**
 * null when there is nothing checked to show: no read yet, or a credit that predates its read. A
 * point closed without credit and with no read (shown at once, after "I'm not sure" or the help
 * buttons alone, or moved on) is shown with an empty read, built here for display and never stored:
 * every label is shown when a point closes.
 */
export function sessionReadInput(point: PointState, spec: Point, known?: ReadonlySet<string | null>): ReadInput | null {
  const labels = spec.notices.map((n) => n.label);
  // On a closed point, the notices left out that may be named now (copy batch 3, C3): after "Show me", or once the learner has every fact
  // the notice rests on (`known`, the facts the session has given or the learner asked for). None while the point is open.
  const nameable = (left: readonly number[]): { notCounted?: string[] } => {
    if (!point.done) return {};
    const named = left.filter((i) => ending(point) === 'shown' || (known !== undefined && (spec.notices[i].relies ?? []).every((id) => known.has(id))));
    return named.length > 0 ? { notCounted: named.map((i) => labels[i]) } : {};
  };
  // A point where less is the call says so only once closed (pointView holds that back while it is open).
  const less: LessRead | null = spec.depth && point.done ? { level: spec.depth.level, wholeOnly: point.wholeOnly === true, source: depthSourceLine(spec.depth) } : null;
  // Closed on the whole habit, every unfound specific was told in the reveal.
  const shownToYou = ending(point) === 'shown' || (less?.wholeOnly ?? false);
  // Waiting on the neutral question after the whole habit, the point is credited on the whole habit and not on its key
  // specific, so checkedRead has no read to give: the page shows the open read it showed before the question was asked.
  const read = checkedRead(point) ?? (!point.done && point.wholeAsked ? (point.read ?? null) : null);
  if (!read) {
    if (!point.done || isCredited(point)) return null;
    // A notice the learner could not be held to when the point closed (review M2) is not shown: its label would name a fact never given.
    const shownHere = spec.notices.map((_, i) => i).filter((i) => !(point.uncounted ?? []).includes(i));
    return {
      labels: shownHere.map((i) => labels[i]),
      ...(shownHere.length < labels.length ? { notices: shownHere } : {}),
      ...nameable(point.uncounted ?? []),
      answers: answersOn(point),
      found: shownHere.map(() => null),
      closed: true,
      credited: false,
      unread: true,
      shownToYou,
      placement: null,
      reason: null,
      acks: [],
      // Only a point where less is the call carries these: every other read is as it was.
      ...(spec.depth ? { whole: null, less } : {}),
    };
  }
  // A notice the learner could not yet be held to (paid run 3, finding 1) is not on the read: as if the point had not got it, in the
  // count and in the rows, open or closed. Its label would name a fact the learner was never given, so it is not shown either.
  const counts = (i: number) => !(read.uncounted ?? []).includes(i) || (read.found[i] ?? null) !== null;
  const kept = spec.notices.map((_, i) => i).filter(counts);
  return {
    labels: labels.filter((_, i) => counts(i)),
    // Where a notice is left out, each label's own notice, so a caller that pairs the input with the stored read pairs them by notice.
    ...(kept.length < spec.notices.length ? { notices: kept } : {}),
    ...nameable(spec.notices.map((_, i) => i).filter((i) => !counts(i))),
    answers: answersOn(point),
    found: spec.notices.map((_, i) => read.found[i] ?? null).filter((_, i) => counts(i)),
    closed: point.done,
    credited: isCredited(point),
    unread: false,
    shownToYou,
    placement: capPlacement(point, read.placement),
    reason: capReason(point, read.placement) ?? read.reason ?? (spec.depth ? lessFixedReason(point, read.placement, spec.depth.level) : fixedReason(point)),
    acks: point.turns.filter((t) => t.kind === 'acknowledge').map((t) => t.text),
    ...(spec.depth ? { whole: read.whole ? { quote: read.whole.text } : null, less } : {}),
  };
}

/**
 * The first-run sample's read, scripted: no model reads the buttons. Its reason is the script's own
 * when the cap left the script's placement as it was, and the cap's reason otherwise; what it got
 * right is the hit's mentor line, once the hit has closed the point with credit.
 */
export function sampleReadInput(state: SampleState, s: Scenario): ReadInput {
  const sc = s.sample!;
  const hit = sc.answers.find((a) => a.kind === 'hit');
  const credited = isCredited(state);
  const closing = { done: state.step === 'closed', outcome: state.outcome, followUps: state.followUps };
  return {
    labels: s.points[sc.point].notices.map((n) => n.label),
    answers: state.answers,
    found: state.found,
    closed: closing.done,
    credited,
    unread: false,
    shownToYou: state.outcome === 'shown',
    placement: state.placement,
    // Where the cap lowered the scripted rung, the cap's line, as a session shows it (copy batch 2, B1 to B3).
    reason: state.placement === null ? null : state.placement === hit?.placement ? (hit.why ?? null) : (capReason(closing, hit?.placement ?? null) ?? fixedReason(closing)),
    acks: credited && hit ? [hit.mentor] : [],
  };
}

interface PanelRow {
  title: string;
  status: string;
  current: boolean;
}


/**
 * The habit card's name, or null when this build has no such card: a habit is never shown by its
 * raw id. The content's lookup throws for a missing card; only that is caught.
 */
export function habitCardName(content: Pick<Content, 'habit'>, id: string): string | null {
  try {
    return content.habit(id).name;
  } catch {
    return null;
  }
}

/** The point's habit name, or null while it must stay unnamed or its card cannot be found. */
export function pointHabitName(state: SessionState, content: Content, index: number): string | null {
  if (!habitNamed(state.points[index])) return null;
  return habitCardName(content, content.scenario(state.scenarioId).points[index].habit);
}

/** The session's chain of points, as the panel lists it. */
export function panelRows(state: SessionState, content: Content): PanelRow[] {
  const scenario = content.scenario(state.scenarioId);
  const spec = scenario.points;
  // On the learner's own scenario no rung is named (the lead, 2026-11-23), whatever a stored session holds.
  const rung = scenario.source !== 'own';
  return state.points.map((point, i) => {
    const input = sessionReadInput(point, spec[i]);
    const end = ending(point);
    let status: string;
    if (end !== null) {
      status = endingText(point)!;
      if (end === 'shown') status += ` · ${OPEN_TO_PRACTICE}`;
      else if (rung && input?.placement) status += ` · ${RUNG_NAME[input.placement]}`;
    } else if (i > state.current) {
      status = 'Still to come';
    } else {
      status = input ? `In progress, ${pointView(input).count}` : 'In progress';
    }
    return { title: pointHabitName(state, content, i) ?? `Point ${i + 1}`, status, current: i === state.current };
  });
}

/** Names of the habits the session touched that are no point's habit in this scenario; a habit with no card is left out. */
export function alsoTouched(state: SessionState, content: Content): string[] {
  const chain = new Set(content.scenario(state.scenarioId).points.map((p) => p.habit));
  return state.touched.filter((id) => !chain.has(id) && !content.sampleOnly(id)).flatMap((id) => habitCardName(content, id) ?? []);
}
