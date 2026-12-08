// The issues list's export (draft triage, Tasks 16 and 19): Home's Export on a triage's row (Markdown), and the list's own Export as
// Markdown and Export as Word on the triage screen, made on the device and saved through the platform's save (a download on the web,
// the save panel in the Mac app). Loaded only by a build that turns draft triage on (App.tsx), so the lead's placeholder export line is
// in no other build.
import { issuesDocx } from '@/doc/export-docx';
import { exportName, issuesMarkdown } from '@/doc/export-md';
import { TriageSchema } from '@/engine/triage/types';
import { UPLOAD_LEGAL } from '@/legal/upload';
import { saveDocument } from '@/platform/desktop';
import type { Store } from '@/store/db';
import { EXPORT_LABELS } from '@/ui/copy-batch-13';

/**
 * Saves the triage's issues list as `kind` (Markdown unless told otherwise), read afresh from the store. Resolves true when saved and
 * false only when the learner dismissed the Mac's save panel (nothing to report); rejects when it could not be saved, the triage
 * unreadable included, so a caller says EXPORT_FAILED for a failure and nothing for a dismissal (Task 16 M4). No provider is part of it.
 */
export async function exportTriage(store: Pick<Store, 'getTriage'>, id: string, now = new Date(), kind: 'md' | 'docx' = 'md'): Promise<boolean> {
  const parsed = TriageSchema.safeParse(await store.getTriage<unknown>(id));
  if (!parsed.success) throw new Error('The triage could not be read to export its issues list.');
  const bytes =
    kind === 'docx'
      ? issuesDocx(parsed.data, EXPORT_LABELS, UPLOAD_LEGAL.exportLine)
      : new TextEncoder().encode(issuesMarkdown(parsed.data, EXPORT_LABELS, UPLOAD_LEGAL.exportLine));
  return saveDocument(exportName(parsed.data, kind, now), kind, bytes);
}
