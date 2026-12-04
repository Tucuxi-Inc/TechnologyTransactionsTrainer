import { useEffect, useId, useLayoutEffect, useRef, useState, type JSX } from 'react';
import type { Content } from '@/content/load';
import { sourceLine } from '@/content/provenance';
import type { Scenario } from '@/content/schema';
import type { GlossTerm } from '@/engine/levels';
import type { StartingPoint } from '@/store/db';
import { FOCUS } from '@/ui/focus';

/** What a screen hands each line it glosses: its terms, whether the glossary is on, and the screen's one `seen` set. */
export interface GlossProps {
  terms: GlossTerm[];
  on: boolean;
  seen: Set<string>;
}

/**
 * What the session screen hands a stage for its words: the glossary's terms and whether it is on, and, for the plain
 * words at the top of Frame, the cards to read them from (null until they are loaded) and the learner's starting point.
 */
export interface StageWords {
  terms: GlossTerm[];
  on: boolean;
  content: Pick<Content, 'card'> | null;
  startingPoint: StartingPoint | null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** One term as a pattern: any case, any run of spaces between its words. */
const patternOf = (term: string) => term.split(/\s+/).map(escape).join('\\s+');

/**
 * Which Glossed line marked each term of a `seen` set. A line rendered twice with the same set (React's development check
 * renders each component twice) finds its own terms already in it; this lets it mark them again, and no other line can.
 * It needs every glossed line to render again with each new set: nothing between a stage and Glossed may be memoized
 * (no `memo` on MentorLine or ColleagueLine, no compiler that memoizes them), or an earlier line would keep its old mark
 * while a later one claimed the same term in the new set, and the term would be marked twice.
 */
const claims = new WeakMap<Set<string>, Map<string, string>>();

type Piece = string | { text: string; meaning: string };

/**
 * The text cut into plain runs and marked terms. Every term is matched as a whole word, any case, longest first, so a
 * term inside a longer one is never matched on its own there. A match is marked the first time its term appears on the
 * screen: not when `seen` already holds it from another line, and not a second time in this line.
 */
export function glossPieces(text: string, terms: GlossTerm[], seen: Set<string>, owner: string): Piece[] {
  if (terms.length === 0) return [text];
  const byLength = [...terms].sort((a, b) => b.term.length - a.term.length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${byLength.map((t) => `(${patternOf(t.term)})`).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  let claimed = claims.get(seen);
  if (!claimed) {
    claimed = new Map();
    claims.set(seen, claimed);
  }
  const here = new Set<string>();
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    const which = m.slice(1).findIndex((g) => g !== undefined);
    const t = byLength[which];
    const key = t.term.toLowerCase();
    const elsewhere = seen.has(key) && claimed.get(key) !== owner;
    if (elsewhere || here.has(key)) continue;
    here.add(key);
    seen.add(key);
    claimed.set(key, owner);
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ text: m[0], meaning: t.meaning });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/**
 * A line of text with the first occurrence on the screen of each glossary term marked: a button named by the term,
 * whose meaning shows on hover, focus and tap and is tied to it by aria-describedby, and which Escape closes. With
 * `on` false, the text alone. Each screen passes one `seen` set, made afresh each time it renders, to its lines in
 * reading order.
 */
export function Glossed({ text, terms, on, seen }: { text: string } & GlossProps): JSX.Element {
  const owner = useId();
  if (!on) return <>{text}</>;
  return (
    <>
      {glossPieces(text, terms, seen, owner).map((p, i) => (typeof p === 'string' ? p : <Term key={i} text={p.text} meaning={p.meaning} />))}
    </>
  );
}

/** The least room kept between a meaning and either side of the page, in pixels (the column's own gutter). */
export const GLOSS_EDGE = 16;

/**
 * One marked term and its meaning. The meaning shows while the pointer is over the term or the meaning (one hover area,
 * so the pointer can move onto it), while the term has focus, and after a tap until focus leaves. Escape, wherever focus
 * is, or a press anywhere outside the term and its meaning, closes it until the pointer or focus comes back. It is placed under the term and moved sideways only as far as
 * keeps it on the page, never wider than the page less its gutters.
 */
function Term({ text, meaning }: { text: string; meaning: string }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const shown = (hover || focus || pinned) && !dismissed;
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  const shiftNow = useRef(0);

  useLayoutEffect(() => {
    if (!shown) return undefined;
    const place = () => {
      const el = box.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const page = document.documentElement.clientWidth || window.innerWidth;
      // Where it sits with no shift, and the furthest left and right it may start.
      const base = r.left - shiftNow.current;
      const left = Math.max(GLOSS_EDGE, Math.min(base, page - GLOSS_EDGE - r.width));
      shiftNow.current = left - base;
      setShift(left - base);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [shown]);

  useEffect(() => {
    if (!shown) return undefined;
    // Registered only while the meaning is open, in the capture phase: an Escape that closes a meaning goes no further,
    // so it does not also dismiss something else listening for Escape (a coach mark, which would be gone for good).
    // With no meaning open, nothing here listens and Escape behaves as it does without the glossary.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.stopImmediatePropagation();
      setDismissed(true);
      setPinned(false);
    };
    // A press anywhere outside the term and its meaning closes it: on a touch screen a tapped button may never take
    // focus (iOS Safari), so losing focus cannot be what closes a tapped meaning there.
    const onPress = (e: Event) => {
      if (e.target instanceof Node && wrap.current?.contains(e.target)) return;
      setDismissed(true);
      setPinned(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress, true);
    document.addEventListener('touchstart', onPress, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('touchstart', onPress, true);
    };
  }, [shown]);

  return (
    <span
      ref={wrap}
      className="relative"
      onMouseEnter={() => {
        setHover(true);
        setDismissed(false);
      }}
      onMouseLeave={() => setHover(false)}
    >
      <button
        type="button"
        data-gloss=""
        aria-describedby={id}
        onFocus={() => {
          setFocus(true);
          setDismissed(false);
        }}
        onBlur={() => {
          setFocus(false);
          setPinned(false);
        }}
        onClick={() => {
          setPinned(true);
          setDismissed(false);
        }}
        // A line break inside a matched term shows as a space; the text itself is not changed.
        className={`rounded whitespace-normal underline decoration-dotted underline-offset-2 ${FOCUS}`}
      >
        {text}
      </button>
      {/* The padding, not a margin, makes the room between term and meaning: the pointer crossing it stays inside. */}
      <span ref={box} data-gloss-box="" hidden={!shown} className="absolute top-full z-10 w-max pt-1" style={{ left: shift, maxWidth: `min(20rem, calc(100vw - ${2 * GLOSS_EDGE}px))` }}>
        <span
          role="tooltip"
          id={id}
          className="block rounded p-2 text-sm whitespace-normal"
          style={{ border: '1px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)', fontFamily: 'var(--font-ui)', fontStyle: 'normal' }}
        >
          {meaning}
        </span>
      </span>
    </span>
  );
}

/**
 * For a learner who is not a lawyer, on a scenario with a topic: the deal in plain words, from the first topic card,
 * labelled as that card's by the one source line every screen uses (`sourceLine`). Null for every other learner and for
 * a scenario with no topic.
 */
export function PlainWords({
  content,
  scenario,
  startingPoint,
}: {
  content: Pick<Content, 'card'>;
  scenario: Pick<Scenario, 'topics'>;
  startingPoint: StartingPoint | null;
}): JSX.Element | null {
  const headingId = useId();
  if (startingPoint !== 'not_lawyer' || scenario.topics.length === 0) return null;
  let card;
  try {
    card = content.card(scenario.topics[0]);
  } catch {
    return null;
  }
  if (card.kind !== 'topic') return null;
  return (
    <section data-plain-words="" aria-labelledby={headingId} className="mb-4 rounded p-3" style={{ background: 'var(--margin)', color: 'var(--ink)' }}>
      <h3 id={headingId} className="mb-2 font-semibold">
        In plain words
      </h3>
      <p className="mb-2 max-w-prose">{card.what_it_is}</p>
      <p className="mb-2 max-w-prose">{card.why_business_cares}</p>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        {sourceLine(card)}
      </p>
    </section>
  );
}
