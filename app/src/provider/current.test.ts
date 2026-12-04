import { ANTHROPIC_NOTICE, OLLAMA_CLOUD_NOTICE, OLLAMA_LOCAL_NOTICE } from '@/legal/provider-notice';

const ENDING =
  'If you bring a real matter, confidentiality and privilege are yours to protect. It is your responsibility to check their terms and decide whether they meet your requirements.';

test("the Anthropic notice is the lead's own, whole, and ends where he ended it", () => {
  expect(ANTHROPIC_NOTICE).toBe(
    'What you type is sent to Anthropic. It is handled under your own agreement with them, including how long they keep it and whether they use it. If you bring a real matter, confidentiality and privilege are yours to protect. It is your responsibility to check their terms and decide whether they meet your requirements.',
  );
  expect(ANTHROPIC_NOTICE.endsWith(ENDING)).toBe(true);
});

test('the Ollama cloud notice ends as the lead wrote it', () => {
  expect(OLLAMA_CLOUD_NOTICE).toBe(
    "This model runs in Ollama's cloud. What you type is sent to Ollama, under your own agreement with them. If you bring a real matter, confidentiality and privilege are yours to protect. It is your responsibility to check their terms and decide whether they meet your requirements.",
  );
  expect(OLLAMA_CLOUD_NOTICE.endsWith(ENDING)).toBe(true);
});

test('neither notice advises on how to protect confidentiality or privilege', () => {
  for (const n of [ANTHROPIC_NOTICE, OLLAMA_CLOUD_NOTICE]) {
    expect(n).not.toMatch(/remove names|identifying details|first\.$/);
    expect(n).not.toContain(':');
  }
});

test('the local Ollama notice is what it was', () => {
  expect(OLLAMA_LOCAL_NOTICE).toBe('This model runs in Ollama on this computer. What you type is sent to Ollama here.');
});
