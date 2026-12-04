import { useId } from 'react';
import type { Matters, Scenario } from '@/content/schema';
import { routeCell, routeTable } from '@/engine/route-table';
import type { SessionState } from '@/engine/session';
import { GIVEN_BEFORE_ADVISE_CELL } from '@/ui/copy-batch-2';
import { ALSO_RESTS_ON, withFact, WOULD_HAVE_TOLD } from '@/ui/copy-batch-3';

export const ROUTE_HEADING = 'What you asked, and what mattered here';
export const NOTHING_ON_THIS = "The scenario had nothing on this, so it can't say whether it mattered.";
/** The heading over the lead's own notes on the "do less" point's statement (the lead's words, R-BX). */
export const EXPERT_NOTES_HEADING = 'How an experienced counsel would handle this';

const MATTERED: Record<Matters, string> = { most: 'Most of all.', yes: 'Yes.', no: 'Not here.' };
const CELL = { borderBottom: '1px solid var(--line)' };

/**
 * The changed fact as it is set into "Suppose …": its own final full stop goes, since the sentence supplies one, and so
 * does one inside a closing quotation mark, which stays; a fact ending in "?" or "!" is set in unchanged, with no full
 * stop after it (C5, R3). Here, beside the table, so Reflect and the finished view set it the same way from plain data.
 */
export function supposedFact(fact: string): string {
  const t = lowerOrdinaryOpener(fact.trim());
  if (/[?!]["”]?$/.test(t)) return t;
  return `${t.replace(/\.+(["”]?)$/, '$1')}.`;
}

/** Function words that are capitalised only because they opened the model's sentence. A closed list: no guessing at names. */
const ORDINARY_OPENERS = new Set([
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'each', 'every', 'any', 'some', 'no', 'all', 'both', 'another',
  'my', 'our', 'your', 'his', 'her', 'its', 'their',
  'he', 'she', 'it', 'we', 'you', 'they', 'there',
  'instead', 'now', 'then', 'also', 'still', 'however',
]);

function lowerOrdinaryOpener(t: string): string {
  const first = /^[A-Za-z]+/.exec(t)?.[0];
  if (!first || !ORDINARY_OPENERS.has(first.toLowerCase())) return t;
  // Only a word capitalised as a plain first letter: not all-caps, not an internal capital.
  if (first !== first[0].toUpperCase() + first.slice(1).toLowerCase()) return t;
  return first[0].toLowerCase() + t.slice(1);
}

/** The lead's notes, each its own paragraph in his order and exactly as stored, under their heading; nothing at all when there are none. */
export function ExpertNotes({ notes }: { notes: readonly string[] }) {
  const headingId = useId();
  if (notes.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="mb-6">
      <h3 id={headingId} className="mb-2 text-lg font-semibold">
        {EXPERT_NOTES_HEADING}
      </h3>
      {notes.map((note, i) => (
        <p key={i} className="mb-3 whitespace-pre-wrap">
          {note}
        </p>
      ))}
    </section>
  );
}

/**
 * Reflect's table of what the learner asked and what mattered, drawn from plain data: the session's state and its scenario. Reflect
 * draws it, and the finished view draws the same one from the stored session. It reads the scenario's facts alone, never the cards,
 * so it stands even where the cards could not be had (the finished view with no content).
 */
export function RouteTable({ scenario, state }: { scenario: Scenario; state: SessionState }) {
  const routeId = useId();
  const rows = routeTable(state, scenario);
  return (
    <>
      <h3 id={routeId} className="mb-2 text-lg font-semibold">
        {ROUTE_HEADING}
      </h3>
      <table aria-labelledby={routeId} className="mb-6 w-full text-left text-sm">
        <thead>
          <tr>
            <th className="py-1 pr-3" style={CELL}>Question</th>
            <th className="py-1 pr-3" style={CELL}>You</th>
            <th className="py-1" style={CELL}>Did it matter in this case?</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="py-2 pr-3 align-top" style={CELL}>{r.question}</td>
              <td className="py-2 pr-3 align-top" style={CELL}>{routeCell(r, GIVEN_BEFORE_ADVISE_CELL)}</td>
              <td className="py-2 align-top" style={CELL}>
                {/* The facts the cell rests on that the learner never saw, before the why (copy batch 3, final): C1 for the question's own fact,
                    C2 for each other fact. */}
                {r.uncovered !== undefined && (
                  <span data-unseen="" className="mb-1 block">
                    {withFact(WOULD_HAVE_TOLD, r.uncovered)}
                  </span>
                )}
                {(r.unseen ?? []).map((fact, k) => (
                  <span key={k} data-unseen="" className="mb-1 block">
                    {withFact(ALSO_RESTS_ON, fact)}
                  </span>
                ))}
                {r.matters === null ? (
                  NOTHING_ON_THIS
                ) : (
                  <>
                    <strong>{MATTERED[r.matters]}</strong> {r.why}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
