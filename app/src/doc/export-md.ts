// The issues list's export (draft triage, Task 14; spec §2, §6.9): the learner's own calls, in the learner's order, made on the
// device as Markdown here and as a Word document in export-docx.ts, both from the one table `issuesTable` builds. What goes in is
// the learner's: their quotes of the document (each checked with inDocument, so a quotation is the document's own text), the facts
// of their corrected reading, their gaps' topics and questions, and their calls, reasons, asks, fallbacks, costs and overall advice.
// What never goes in: the mentor's hidden reading, its turns, its press questions, or any other model text.
import { inDocument } from '@/engine/triage/sections';
import { productLens, type DraftCall, type Issue, type ProductCall, type Triage } from '@/engine/triage/types';

/** The export's headings and fixed words. Copy keys from Task 15 (copy-batch-13) fill them; until then the caller passes them. */
export interface ExportLabels {
  heading: string;
  rank: string;
  clause: string;
  call: string;
  reason: string;
  /** A draft's columns for the ask and the fallback. */
  ask: string;
  fallback: string;
  /** The product lens's names for the same two: the change required, and the alternative that still meets the team's goal. */
  change: string;
  alternative: string;
  undoable: string;
  cost: string;
  specialist: string;
  overall: string;
  /** A gap's clause: "Not addressed in the document". */
  notAddressed: string;
  /** A gap's question column: "Question for the team" (product lens) or "Question for the other side" (draft). */
  questionForTeam: string;
  questionForOtherSide: string;
  yes: string;
  no: string;
  calls: Record<DraftCall | ProductCall, string>;
  advice: Record<NonNullable<Triage['advice']>['overall'], string>;
}

/** The list as both formats write it: the heading, the overall advice (product lens only), the table, and the export line last. */
export interface IssuesTable {
  heading: string;
  /** The overall advice's paragraph, or null. */
  advice: string | null;
  header: string[];
  rows: string[][];
  exportLine: string;
}

/** The issues in the learner's order: `order` first, then any issue it does not name, in the record's order. */
function ordered(t: Triage): Issue[] {
  const byId = new Map(t.issues.map((i) => [i.id, i]));
  const first = t.order.flatMap((id) => byId.get(id) ?? []);
  return [...new Set([...first, ...t.issues])];
}

/** The clause cell: the section's number, then the quote in quotation marks; the fact, for a question; the gap's label and topic. */
function clause(t: Triage, issue: Issue, labels: ExportLabels): string {
  if (issue.gap !== null) return `${labels.notAddressed}: ${issue.gap.topic}`;
  if (issue.fact !== null) {
    const facts = t.reading !== null && 'facts' in t.reading ? t.reading.facts : [];
    return facts[issue.fact] ?? '';
  }
  if (issue.quote === null || !('docText' in t.source)) return '';
  const { docText, sections } = t.source;
  const parent = issue.quote.sectionId.replace(/[a-z]+$/, '');
  const section = sections.find((s) => s.id === issue.quote!.sectionId) ?? sections.find((s) => s.id === parent);
  const number = section?.number ?? null;
  // A quote that is not the document's text at its place is never written as a quotation: only its section's number stays.
  const quote = inDocument(docText, sections, issue.quote) ? `“${issue.quote.text}”` : null;
  return [number, quote].filter((x) => x !== null).join(' ');
}

/** The table both formats write: rank, clause, call, reason, ask, fallback; the gap's question; the product lens's columns. */
export function issuesTable(t: Triage, labels: ExportLabels, exportLine: string): IssuesTable {
  const product = productLens(t);
  const issues = ordered(t);
  const gaps = issues.some((i) => i.gap !== null);
  const header = [
    labels.rank,
    labels.clause,
    labels.call,
    labels.reason,
    product ? labels.change : labels.ask,
    product ? labels.alternative : labels.fallback,
    ...(gaps ? [product ? labels.questionForTeam : labels.questionForOtherSide] : []),
    ...(product ? [labels.undoable, labels.cost, labels.specialist] : []),
  ];
  const rows = issues.map((issue, i) => {
    const undoable = issue.undoable === null ? '' : issue.undoable ? labels.yes : labels.no;
    return [
      String(i + 1),
      clause(t, issue, labels),
      issue.call === null ? '' : labels.calls[issue.call],
      issue.reason,
      issue.ask,
      issue.fallback,
      ...(gaps ? [issue.gap?.question ?? ''] : []),
      ...(product ? [[undoable, issue.undoReason].filter((x) => x !== '').join('. '), issue.cost, issue.specialist ?? ''] : []),
    ];
  });
  const advice = product && t.advice !== null ? `${labels.overall}: ${labels.advice[t.advice.overall]}. ${t.advice.text}`.trim() : null;
  return { heading: labels.heading, advice, header, rows, exportLine };
}

/**
 * Text made literal in Markdown: each character Markdown could read as markup is backslash-escaped, a line break is <br>, and a
 * paragraph that opens as a list item or a setext underline ("- ", "+ ", "= ", "1. ", "2) ") has that mark escaped, so it stays a
 * paragraph (Task 14 minor).
 */
function md(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\\`*_[\]<>|#]/g, (c) => `\\${c}`)
    .replace(/^(\s*)([-+=])/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])/, '$1\\$2')
    .replace(/\n/g, '<br>');
}

/** The issues list as Markdown: a heading, the overall advice (product lens), one table, and the export line as the last paragraph. */
export function issuesMarkdown(t: Triage, labels: ExportLabels, exportLine: string): string {
  const table = issuesTable(t, labels, exportLine);
  const row = (cells: string[]) => `| ${cells.map(md).join(' | ')} |`;
  const blocks = [
    `# ${md(table.heading)}`,
    ...(table.advice === null ? [] : [md(table.advice)]),
    [row(table.header), `|${table.header.map(() => ' --- |').join('')}`, ...table.rows.map(row)].join('\n'),
    md(table.exportLine),
  ];
  return `${blocks.join('\n\n')}\n`;
}

/** The export's file name: the date only (the learner's own day), never the document's name. */
export function exportName(_t: Triage, kind: 'md' | 'docx', now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `issues-list-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.${kind}`;
}
