// Copy batch 15 (M326): the offline line is Final, marked by the lead on 2026-12-08, in his words, with no Draft left.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { TRIAGE_OFFLINE } from './copy-batch-15';

test('M326 is held character for character and the batch says Final, with no Draft left', () => {
  expect(TRIAGE_OFFLINE).toBe("That couldn't be opened without a connection. Check you're online and try again.");
  const src = readFileSync(join(import.meta.dirname, 'copy-batch-15.ts'), 'utf8');
  const h = src.slice(0, src.indexOf('*/'));
  expect(h).toContain('Final: marked by the lead, 2026-12-08 (relayed by the design session; his words, "Yes, mark it Final").');
  expect(src).not.toMatch(/\bDraft\b/);
});
