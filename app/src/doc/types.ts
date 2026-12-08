// What the draft-triage reader gives (Task 2), shared by read.ts, pdf.ts and docx.ts. No library is imported here.

export type DocKind = 'pdf' | 'docx';

/**
 * One line of a document's text. `page` is the PDF page it is on (null for a .docx). `number` is the clause number Word's automatic
 * numbering shows for the paragraph (a .docx only, decimal lists only; never in `text`, never guessed). `heading` is a heading style or
 * a bold whole line (a .docx: any; a PDF: a line under 120 characters set wholly in a bold font).
 */
export interface DocLine {
  text: string;
  page: number | null;
  number: string | null;
  heading: boolean;
}

export type DocRefusal = 'scanned' | 'encrypted' | 'unreadable' | 'not_supported' | 'empty' | 'too_long';

export type DocRead = { ok: true; kind: DocKind; name: string; lines: DocLine[]; pages: number | null } | { ok: false; why: DocRefusal };

/** The pages the too-long refusal names ("up to 300,000 characters, or 100 standard pages", DOC_REFUSALS.too_long): what DOC_TEXT_MAX and DOC_FILE_BYTES_MAX allow. */
export const DOC_PAGES_ABOUT = 100;

/** The most text a document may hold, in characters over all its lines: about DOC_PAGES_ABOUT pages (a 60-page MSA is about 180,000). */
export const DOC_TEXT_MAX = DOC_PAGES_ABOUT * 3_000;

/**
 * The largest file the start screen reads (Task 21, finding A15), checked by its size before a byte of it is read: a PDF is read on the
 * page's own thread (the CSPs allow no worker), so a very large one would hold the page while it is parsed. A text PDF or .docx of about
 * DOC_PAGES_ABOUT pages is well under it; one over it is refused as too long, with nothing stored or sent.
 */
export const DOC_FILE_BYTES_MAX = 30 * 1024 * 1024;

/** Runs of white space made one space, and the ends trimmed. */
export const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The lines' characters, counted as DOC_TEXT_MAX counts them. */
export const textLength = (lines: readonly DocLine[]): number => lines.reduce((n, l) => n + l.text.length, 0);

/** A read that went through: refused as empty when no line holds text, as too long when the text is over DOC_TEXT_MAX. */
export function finish(kind: DocKind, name: string, lines: DocLine[], pages: number | null): DocRead {
  const kept = lines.filter((l) => l.text !== '');
  if (kept.length === 0) return { ok: false, why: 'empty' };
  if (textLength(kept) > DOC_TEXT_MAX) return { ok: false, why: 'too_long' };
  return { ok: true, kind, name, lines: kept, pages };
}
