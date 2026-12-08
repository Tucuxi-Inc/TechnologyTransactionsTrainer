// The issues list on the triage screen (draft triage, Task 19; spec §2, §6.8, §6.9): the learner's own list, from the sort onward, as
// the export writes it (the same table, `issuesTable`), with Export as Markdown and Export as Word. Made on the device; no model call.
import { useId, useState } from 'react';
import { issuesTable } from '@/doc/export-md';
import { ISSUES_LIST_FROM, type Triage } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { EXPORT_DOCX, EXPORT_FAILED, EXPORT_LABELS, EXPORT_MD, ISSUES_LIST_HEADING } from '@/ui/copy-batch-13';
import { QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { exportTriage } from './exportTriage';

/**
 * The learner's issues list: nothing before the sort (spec §6.8); from it on, the list in the learner's order (their calls, reasons,
 * asks and fallbacks, a gap's question, and on the product lens the overall advice and its columns), and its two exports, each read
 * afresh from the store (the triage is saved as the learner goes). The mentor's hidden reading is never on it.
 */
export function IssuesList({ triage, store }: { triage: Triage; store: Pick<Store, 'getTriage'> }) {
  const headingId = useId();
  const [failed, setFailed] = useState(false);
  if (!ISSUES_LIST_FROM.has(triage.step)) return null;
  // The export line is the export's own; on screen the list is the learner's work alone.
  const table = issuesTable(triage, EXPORT_LABELS, '');
  const save = (kind: 'md' | 'docx') => {
    setFailed(false);
    // Dismissed (false) is the learner's own choice and says nothing; a save that failed says so.
    exportTriage(store, triage.id, new Date(), kind).catch((e: unknown) => {
      console.warn('Could not export the issues list.', e);
      setFailed(true);
    });
  };
  return (
    <section aria-labelledby={headingId} className="mt-10" style={{ fontFamily: 'var(--font-ui)' }}>
      <h2 id={headingId} className="mb-3 text-xl font-semibold">
        {ISSUES_LIST_HEADING}
      </h2>
      {table.advice !== null && <p className="mb-3">{table.advice}</p>}
      <div className="mb-3 overflow-x-auto">
        <table className="w-full text-sm" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {table.header.map((h) => (
                <th key={h} scope="col" className="p-2 text-left align-top" style={{ border: '1px solid var(--line)' }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row[0]}>
                {row.map((cell, i) => (
                  <td key={i} className="p-2 align-top" style={{ border: '1px solid var(--line)' }}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => save('md')} className={QUIET_CLASS} style={QUIET}>
          {EXPORT_MD}
        </button>
        <button type="button" onClick={() => save('docx')} className={QUIET_CLASS} style={QUIET}>
          {EXPORT_DOCX}
        </button>
      </div>
      <p aria-live="polite" className="mt-2 text-sm">
        {failed ? EXPORT_FAILED : ''}
      </p>
    </section>
  );
}
