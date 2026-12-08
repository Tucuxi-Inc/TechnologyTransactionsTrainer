import { describe, expect, test } from 'vitest';
import { assertCleared, NoticeNeeded, resumeCleared } from './consent';
import { asCleared, TRIAGE } from './triage-test-kit';
import { vocabularyOf } from '@/engine/own/identify';
import { ScriptedProvider } from '@/provider/scripted';
import { readStructure } from './structure';

const P = { id: 'scripted', model: 'scripted-1' } as const;
const cleared = asCleared({ triageId: TRIAGE.id, provider: 'scripted', model: 'scripted-1' });

describe('assertCleared', () => {
  test('passes when the triage, provider and model all match', () => {
    expect(() => assertCleared(cleared, P, TRIAGE.id)).not.toThrow();
  });
  test('throws NoticeNeeded when the model differs', () => {
    expect(() => assertCleared(cleared, { ...P, model: 'other' }, TRIAGE.id)).toThrow(NoticeNeeded);
  });
  test('throws NoticeNeeded when the provider differs', () => {
    expect(() => assertCleared(cleared, { ...P, id: 'anthropic' }, TRIAGE.id)).toThrow(NoticeNeeded);
  });
  test("throws NoticeNeeded for another triage's consent", () => {
    expect(() => assertCleared(cleared, P, 'another-triage')).toThrow(NoticeNeeded);
  });
});

describe('resumeCleared', () => {
  const consent = { provider: 'scripted', model: 'scripted-1', at: 1 } as const;
  test('gives a Cleared for the same triage, provider and model', () => {
    const c = resumeCleared({ id: TRIAGE.id, consent }, P);
    expect(c).not.toBeNull();
    expect(c).toMatchObject({ triageId: TRIAGE.id, provider: 'scripted', model: 'scripted-1' });
    expect(() => assertCleared(c!, P, TRIAGE.id)).not.toThrow();
  });
  test('gives null when the model changed', () => {
    expect(resumeCleared({ id: TRIAGE.id, consent }, { ...P, model: 'other' })).toBeNull();
  });
  test('gives null when the provider changed', () => {
    expect(resumeCleared({ id: TRIAGE.id, consent }, { ...P, id: 'ollama' })).toBeNull();
  });
  test('gives null when no consent was recorded', () => {
    expect(resumeCleared({ id: TRIAGE.id, consent: null }, P)).toBeNull();
  });
});

// Written here against Task 6's readStructure; enabled there.
test('readStructure throws NoticeNeeded when the model differs, and no call is made', async () => {
  const p = new ScriptedProvider([{ purpose: 'read_structure', reply: {} }]);
  // The notice named model scripted-1; the provider now runs model "scripted".
  await expect(readStructure(p, cleared, TRIAGE, vocabularyOf({ words: [], acronyms: [] }))).rejects.toThrow(NoticeNeeded);
  expect(p.calls).toHaveLength(0);
});
