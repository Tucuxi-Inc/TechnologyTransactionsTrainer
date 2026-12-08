// A PDF's text layer, page by page (draft triage, Task 2), with pdf.js (pdfjs-dist, legacy build) on the page's own thread, under the
// app's policy (worker-src 'none', no eval): the worker's message handler is a same-origin dynamic import put on `globalThis.pdfjsWorker`
// before getDocument, so pdf.js never tries `new Worker` (which the policy blocks, and logs), and `isEvalSupported: false` is passed
// (see below). No worker URL is set, and nothing is fetched: the bytes are given as data, and `useWorkerFetch: false`.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import { finish, tidy, type DocLine, type DocRead } from './types';

/** Under either, a PDF's text layer is taken to be a scan's (a few stamped characters at most), not the document's text. */
export const SCAN_MIN_CHARS = 200;
export const SCAN_MIN_CHARS_PER_PAGE = 20;

/** True when the text holds fewer than SCAN_MIN_CHARS non-space characters over all pages, or fewer than SCAN_MIN_CHARS_PER_PAGE a page on average. */
export function looksScanned(lines: readonly DocLine[], pages: number): boolean {
  const chars = lines.reduce((n, l) => n + l.text.replace(/\s/g, '').length, 0);
  return chars < SCAN_MIN_CHARS || chars / Math.max(1, pages) < SCAN_MIN_CHARS_PER_PAGE;
}

let workerReady: Promise<void> | null = null;
/** The worker module on the page's own global, imported once. */
function ensureWorker(): Promise<void> {
  workerReady ??= import('pdfjs-dist/legacy/build/pdf.worker.min.mjs').then((worker) => {
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
  });
  return workerReady;
}

interface TextItemLike {
  str: string;
  hasEOL: boolean;
  transform: number[];
  fontName?: string;
}
interface FontLike {
  bold?: boolean;
  black?: boolean;
}

/** A heading is a short line (under this many characters) set wholly in a bold font. */
export const HEADING_MAX_CHARS = 120;
const isTextItem = (x: unknown): x is TextItemLike => typeof x === 'object' && x !== null && 'str' in x && 'transform' in x;

/** One page's text items made into lines: a new line at each end-of-line mark, or where the baseline moves. */
function pageLines(items: readonly unknown[], page: number, isBold: (fontName: string | undefined) => boolean): DocLine[] {
  const lines: DocLine[] = [];
  let parts: string[] = [];
  let baseline: number | null = null;
  let allBold = true;
  const flush = () => {
    const text = tidy(parts.join(''));
    if (text) lines.push({ text, page, number: null, heading: allBold && text.length < HEADING_MAX_CHARS });
    parts = [];
    allBold = true;
  };
  for (const item of items) {
    if (!isTextItem(item)) continue;
    const y = item.transform[5];
    if (baseline !== null && item.str !== '' && Math.abs(y - baseline) > 2) flush();
    if (item.str !== '') baseline = y;
    parts.push(item.str);
    if (item.str.trim() !== '' && !isBold(item.fontName)) allBold = false;
    if (item.hasEOL) {
      flush();
      baseline = null;
    }
  }
  flush();
  return lines;
}

/** The text of a PDF, or why it cannot be read: a password ('encrypted'), a scan ('scanned'), anything else pdf.js refuses ('unreadable'). */
export async function readPdf(bytes: ArrayBuffer, name = 'document.pdf'): Promise<DocRead> {
  await ensureWorker();
  // pdf.js may take the buffer it is given (transfer), so it reads a copy and the caller's bytes are left whole.
  // isEvalSupported: pdfjs-dist 6.5.438 has no eval path left (no `new Function`, and the option is no longer in its types), so it
  // ignores this; it is passed so an upgrade that brings the path back finds it off. The policy's lack of 'unsafe-eval' is the guard.
  const params: Parameters<typeof pdfjs.getDocument>[0] & { isEvalSupported: false } = {
    data: new Uint8Array(bytes.slice(0)),
    isEvalSupported: false,
    useWorkerFetch: false,
  };
  const task = pdfjs.getDocument(params);
  try {
    const doc = await task.promise;
    const lines: DocLine[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      // The font objects (with pdf.js's own `bold` and `black`, read from the font's name and descriptor) are on the page's commonObjs
      // once its operator list is read. A font that is not there, or says neither, is not bold: no heading is marked on a guess.
      await page.getOperatorList();
      const bold = new Map<string, boolean>();
      const isBold = (fontName: string | undefined): boolean => {
        if (!fontName) return false;
        let b = bold.get(fontName);
        if (b === undefined) {
          const f = page.commonObjs.has(fontName) ? (page.commonObjs.get(fontName) as FontLike | null) : null;
          b = f?.bold === true || f?.black === true;
          bold.set(fontName, b);
        }
        return b;
      };
      lines.push(...pageLines(content.items, n, isBold));
    }
    if (doc.numPages === 0) return { ok: false, why: 'unreadable' };
    if (looksScanned(lines, doc.numPages)) return { ok: false, why: 'scanned' };
    return finish('pdf', name, lines, doc.numPages);
  } catch (e) {
    return { ok: false, why: e instanceof pdfjs.PasswordException || (e as { name?: string })?.name === 'PasswordException' ? 'encrypted' : 'unreadable' };
  } finally {
    await task.destroy();
  }
}
