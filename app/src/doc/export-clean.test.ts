// The issues list's export, cleaned (Task 21, finding A16 / Task 14 minors): the Word document drops characters XML 1.0 does not allow,
// lone surrogates among them, so Word opens it; and a Markdown paragraph that opens with a list mark stays a paragraph.
import { strFromU8, unzipSync } from 'fflate';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { EXPORT_LABELS } from '@/ui/copy-batch-13';
import { issuesDocx } from './export-docx';
import { issuesMarkdown } from './export-md';

const documentXml = (t: Triage, line = 'LINE') => strFromU8(unzipSync(issuesDocx(t, EXPORT_LABELS, line))['word/document.xml']);

test('the Word document drops control characters and lone surrogates, and keeps a whole pair', () => {
  const reason = `Low\u0001 cap\uD800 for\uDC00 a breach 😀 of data￾.`;
  const t: Triage = { ...TRIAGE, issues: TRIAGE.issues.map((i) => (i.id === 'i1' ? { ...i, reason } : i)) };
  const xml = documentXml(t);
  expect(xml).toContain('Low cap for a breach 😀 of data.');
  expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/);
  expect(xml).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
}); // fails if esc keeps a lone surrogate (LONE_SURROGATE) or a control character (NOT_XML)

test('a Markdown paragraph that opens with a list mark is escaped, so it stays a paragraph', () => {
  const numbered = issuesMarkdown(TRIAGE, EXPORT_LABELS, '1. Made on this device.').trimEnd().split('\n\n').at(-1);
  expect(numbered).toBe('1\\. Made on this device.');
  const dashed = issuesMarkdown(TRIAGE, EXPORT_LABELS, '- Made on this device.').trimEnd().split('\n\n').at(-1);
  expect(dashed).toBe('\\- Made on this device.');
  // Words that only hold a number or a dash later are left as they are.
  expect(issuesMarkdown(TRIAGE, EXPORT_LABELS, 'Made on day 1. A-OK.').trimEnd().split('\n\n').at(-1)).toBe('Made on day 1. A-OK.');
}); // fails if md() leaves a leading list mark unescaped
