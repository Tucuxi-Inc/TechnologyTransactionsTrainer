// Reading a learner's document on the device (draft triage, Task 2): the text of a PDF (pdf.js) or a .docx (fflate and DOMParser),
// line by line. Nothing is fetched and nothing is sent: the bytes come from the learner's file. Load this module through loadReader
// (load.ts), never statically, so its libraries stay out of the entry chunk. The PDF library is a further chunk of its own, loaded
// only when the bytes are a PDF.
import { readDocx } from './docx';
import type { DocRead } from './types';

export { DOC_TEXT_MAX } from './types';
export type { DocKind, DocLine, DocRead, DocRefusal } from './types';
export { readDocx };

/** The PDF reader, loaded only for a PDF. */
export const readPdf = async (bytes: ArrayBuffer, name?: string): Promise<DocRead> => (await import('./pdf')).readPdf(bytes, name);

const startsWith = (b: Uint8Array, sig: readonly number[]) => sig.every((x, i) => b[i] === x);
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // PK\3\4, a zip's first local file header

/**
 * The text of a PDF or .docx, or the reason it cannot be read. The kind is decided by the bytes (a PDF's `%PDF-`, or a zip that holds
 * `word/document.xml`), never by the name: a file named .pdf or .docx whose bytes are neither is unreadable, and any other file is
 * not supported.
 */
export async function readDocument(file: { name: string; bytes: ArrayBuffer }): Promise<DocRead> {
  const head = new Uint8Array(file.bytes, 0, Math.min(8, file.bytes.byteLength));
  if (startsWith(head, PDF_SIGNATURE)) return readPdf(file.bytes, file.name);
  if (startsWith(head, ZIP_SIGNATURE)) return readDocx(file.bytes, file.name);
  return /\.(pdf|docx)$/i.test(file.name.trim()) ? { ok: false, why: 'unreadable' } : { ok: false, why: 'not_supported' };
}
