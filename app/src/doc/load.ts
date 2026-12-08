// The only way in to the draft-triage reader: a dynamic import, so neither the PDF library nor the zip library is in the entry chunk
// (scripts/check-bundle.mjs fails the build if the PDF library is).

export const loadReader = (): Promise<typeof import('./read')> => import('./read');
