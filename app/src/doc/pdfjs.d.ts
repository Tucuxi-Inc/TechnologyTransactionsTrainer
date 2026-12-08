// pdfjs-dist types its legacy build's pdf.mjs, not the minified files the reader imports (the decision record's loading pattern).
// They are the same module, so they take the same types; the worker module is used only as an opaque object.
declare module 'pdfjs-dist/legacy/build/pdf.min.mjs' {
  export * from 'pdfjs-dist/legacy/build/pdf.mjs';
}
declare module 'pdfjs-dist/legacy/build/pdf.worker.min.mjs' {
  export const WorkerMessageHandler: unknown;
}
