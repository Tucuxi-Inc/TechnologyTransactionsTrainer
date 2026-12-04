// The name a test's temp folder starts with: its kind and this run's id (ruling T35-b), so the temp-folder guard
// (test-temp-guard.ts) counts only folders this run made. Make a folder with mkdtempSync(join(tmpdir(), tempPrefix(…)))
// and remove it by the exact path mkdtempSync gave back.
import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** This run's id, set once by the temp-folder guard and read by every worker. */
    tttTempRun: string;
  }
}

export const tempPrefix = (kind: 'app' | 'suite'): string => `ttt-${kind}-${inject('tttTempRun')}-`;
