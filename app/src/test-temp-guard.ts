// Vitest global setup, for the app's suite and the private runner's (scripts/ttt-suite/vitest.config.ts): a run fails if it
// leaves behind a temp entry it made itself. Each run has its own id, given to the workers (`inject('tttTempRun')`); a
// test names its temp folders with `tempPrefix` (test-temp.ts), so only `ttt-app-<id>-…` and `ttt-suite-<id>-…` are this
// run's. A folder another run on this machine made meanwhile is not counted, and the temp directory is listed once, at
// the end (ruling T35-b). A folder made without the prefix is not seen.
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { TestProject } from 'vitest/node';

export default function setup(project: TestProject): () => void {
  const run = `${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
  project.provide('tttTempRun', run);
  const mine = new RegExp(`^ttt-(?:app|suite)-${run}-`);
  return () => {
    const left = readdirSync(tmpdir()).filter((n) => mine.test(n)).sort();
    if (left.length > 0) throw new Error(`The tests left ${left.length} temp folder(s) behind in ${tmpdir()}: ${left.join(', ')}. Remove each when its test ends.`);
  };
}
