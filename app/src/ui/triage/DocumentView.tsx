import { useId, useMemo, useRef, useState } from 'react';
import { quoteFromSelection, quotePieces, type DocQuote, type DocSection } from '@/engine/triage/sections';
import { QUOTE_REFUSALS } from '@/ui/copy-batch-13';
import { DOCUMENT_LABEL, QUOTE_FROM_LABEL, QUOTE_PICKER, QUOTE_SECTION_LABEL, QUOTE_TAKE, QUOTE_TO_LABEL } from '@/ui/copy-batch-14';
import { FOCUS } from '@/ui/focus';
import { QUIET, QUIET_CLASS } from '@/ui/session/parts';

/**
 * The document's text as one string, rebuilt from its sections: each section's text at its own place, a line break between sections
 * (the reader joined the document's lines with one), so a section's offsets are the document's.
 */
function textOf(sections: readonly DocSection[]): string {
  const end = sections.reduce((n, s) => Math.max(n, s.end), 0);
  const chars = Array.from({ length: end }, () => '\n');
  for (const s of sections) for (let i = 0; i < s.text.length; i++) chars[s.start + i] = s.text[i];
  return chars.join('');
}

/** A section's accessible name: its own number and heading, or for a part with no number, its heading (its opening words) alone. */
const nameOf = (s: DocSection): string => [s.number, s.heading].filter((x) => x !== null && x !== '').join(' ');

/**
 * Whether a section's number must be shown apart from its text: it has one, and its text does not already open with it (a number Word
 * gives by its automatic numbering is not in the text; "9. Fees" or "Section 9" is).
 */
export function numberApart(s: Pick<DocSection, 'number' | 'text'>): boolean {
  if (s.number === null || s.number === '') return false;
  const n = s.number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return !new RegExp(`^\\s*(?:(?:Section|Article)\\s+|§\\s?)?${n}(?![\\d]|\\.\\d)`, 'i').test(s.text);
}

/**
 * The learner's document in the sweep (spec §6.4): every section with its own number and heading, as the reader found them, and its
 * whole text, and nothing else: no model text, nothing marked. A selection the learner makes in it is made a quote of the document's
 * own text at its own place (`quoteFromSelection`) and handed to `onQuote`; one that cannot be quoted (empty, too long, or across two
 * sections) is refused with its line, and nothing is handed on.
 */
export function DocumentView({
  sections,
  onQuote,
  onRefused,
}: {
  sections: readonly DocSection[];
  onQuote: (q: DocQuote) => void;
  /** A selection was refused: the quote held from an earlier one no longer stands for what the learner chose (Task 17 minor). */
  onRefused?: () => void;
}) {
  const docText = useMemo(() => textOf(sections), [sections]);
  const [refused, setRefused] = useState<keyof typeof QUOTE_REFUSALS | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const lineId = useId();

  /** A quote made (by a selection or the keyboard picker) handed on, or its refusal said. */
  const hand = (q: ReturnType<typeof quoteFromSelection>) => {
    if ('refused' in q) {
      setRefused(q.refused);
      onRefused?.();
      return;
    }
    setRefused(null);
    onQuote(q);
  };

  /** Where a point of the selection stands in the document, or null when it is not in a section's text. */
  const offsetOf = (node: Node, offset: number): number | null => {
    const at = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
    // A point in a section's shown number (Word's own numbering, not in the text) stands at the start of the section's text: the
    // number is never part of a quote.
    const num = at?.closest('[data-number]');
    if (num && ref.current?.contains(num)) {
      const s = sections.find((x) => x.id === num.getAttribute('data-number'));
      return s ? s.start : null;
    }
    const el = at?.closest('[data-text]');
    if (!el || !ref.current?.contains(el)) return null;
    const s = sections.find((x) => x.id === el.getAttribute('data-text'));
    if (!s) return null;
    const r = document.createRange();
    r.setStart(el, 0);
    r.setEnd(node, offset);
    return s.start + r.toString().length;
  };

  const take = () => {
    const sel = document.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const a = offsetOf(range.startContainer, range.startOffset);
    const b = offsetOf(range.endContainer, range.endOffset);
    if (a === null && b === null) return;
    // One end outside every section's text: the selection runs out of the section it began in.
    hand(a === null || b === null ? ({ refused: 'across_sections' } as const) : quoteFromSelection(docText, sections, a, b));
  };

  return (
    <div data-document="">
      <div
        ref={ref}
        role="region"
        aria-label={DOCUMENT_LABEL}
        aria-describedby={lineId}
        // Focusable, so a keyboard can scroll the document (and, where the browser lets it, select in it).
        tabIndex={0}
        onMouseUp={take}
        onKeyUp={take}
        className={`max-h-[32rem] overflow-y-auto rounded p-4 ${FOCUS}`}
        style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)', fontFamily: 'var(--font-ui)' }}
      >
        {sections.map((s) => (
          <section key={s.id} aria-label={nameOf(s)} className="mb-3 flex gap-2">
            {numberApart(s) && (
              // The number Word shows, which its text does not hold: shown, and never part of a selection's quote. The section's
              // accessible name already says it.
              <span data-number={s.id} aria-hidden="true" className="shrink-0 font-semibold select-none">
                {s.number}
              </span>
            )}
            <p data-text={s.id} className="whitespace-pre-wrap">
              {s.text}
            </p>
          </section>
        ))}
      </div>
      <p id={lineId} role="status" className="mt-1 text-sm">
        {refused ? QUOTE_REFUSALS[refused] : ''}
      </p>
      <KeyboardQuote sections={sections} onTake={(a, b) => hand(quoteFromSelection(docText, sections, a, b))} />
    </div>
  );
}

const PICK = `w-full rounded p-2 ${FOCUS}`;
const PICK_STYLE = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };

/**
 * The keyboard's way to a quote (Task 21, finding A2): a disclosure that opens three pickers, the section, then the piece of its text the
 * quote runs from and the piece it runs to (`quotePieces`: its sentences, a long one cut after its commas), and Quote these words. The
 * quote is the document's own text from the first piece's start to the last's end, held as a selection's is (`quoteFromSelection`), so
 * the same refusals apply. No pointer and no caret browsing needed.
 */
function KeyboardQuote({ sections, onTake }: { sections: readonly DocSection[]; onTake: (start: number, end: number) => void }) {
  const [open, setOpen] = useState(false);
  const [sectionId, setSectionId] = useState(sections[0]?.id ?? '');
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const panel = useId();
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];
  const pieces = useMemo(() => (section ? quotePieces(section.text) : []), [section]);
  if (!section) return null;
  const label = (i: number) => {
    const p = pieces[i];
    const words = section.text.slice(p.start, p.end);
    return words.length > 80 ? `${words.slice(0, 77)}…` : words;
  };
  const take = () => {
    const [a, b] = from <= to ? [from, to] : [to, from];
    if (!pieces[a] || !pieces[b]) return;
    onTake(section.start + pieces[a].start, section.start + pieces[b].end);
  };
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((x) => !x)} className={`text-sm ${QUIET_CLASS}`} style={QUIET}>
        {QUOTE_PICKER}
      </button>
      {open && (
        <div id={panel} className="mt-2 grid gap-2">
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">{QUOTE_SECTION_LABEL}</span>
            <select
              value={section.id}
              onChange={(e) => {
                setSectionId(e.target.value);
                setFrom(0);
                setTo(0);
              }}
              className={PICK}
              style={PICK_STYLE}
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {nameOf(s) || s.text.slice(0, 60)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">{QUOTE_FROM_LABEL}</span>
            <select value={from} onChange={(e) => setFrom(Number(e.target.value))} className={PICK} style={PICK_STYLE}>
              {pieces.map((_, i) => (
                <option key={i} value={i}>
                  {label(i)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">{QUOTE_TO_LABEL}</span>
            <select value={to} onChange={(e) => setTo(Number(e.target.value))} className={PICK} style={PICK_STYLE}>
              {pieces.map((_, i) => (
                <option key={i} value={i}>
                  {label(i)}
                </option>
              ))}
            </select>
          </label>
          <div>
            <button type="button" onClick={take} className={`text-sm ${QUIET_CLASS}`} style={QUIET}>
              {QUOTE_TAKE}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
