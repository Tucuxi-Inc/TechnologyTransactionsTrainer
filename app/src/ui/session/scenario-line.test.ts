// The line that says which models wrote a scenario: the lead's label A (doc c920a58b, rev 3). Both models are named only when both are
// recorded and differ; otherwise the line is what it was.
import { describe, expect, test } from 'vitest';
import { OWN_LINE } from '@/engine/own/plan';
import { BUILT_ON_EARLIER_LINE } from '@/ui/copy-batch-12';
import { generatedLine, sayAgainLine, scenarioLine } from './parts';

describe('which models wrote a scenario', () => {
  test('a look-alike built on a scenario another model wrote names both, the later model first', () => {
    expect(scenarioLine({ source: 'generated', generator_model: 'now', earlier_model: 'before' })).toBe(BUILT_ON_EARLIER_LINE('now', 'before'));
    expect(BUILT_ON_EARLIER_LINE('now', 'before')).toContain('(now, building on one by before)');
  });

  test.each([
    ['the same model', { generator_model: 'now', earlier_model: 'now' }, generatedLine('now')],
    ['the same model, spaced otherwise', { generator_model: 'now', earlier_model: '  now ' }, generatedLine('now')],
    ['no earlier model recorded', { generator_model: 'now' }, generatedLine('now')],
    ['no later model recorded', { earlier_model: 'before' }, generatedLine('unknown')],
  ])('%s: the line is today\'s', (_what, models, want) => {
    expect(scenarioLine({ source: 'generated', ...models })).toBe(want);
  });

  test('a seed says nothing, and the learner\'s own scenario says its own line, whatever is recorded', () => {
    expect(scenarioLine({ source: 'seed', generator_model: 'now', earlier_model: 'before' })).toBeNull();
    expect(scenarioLine({ source: 'own', generator_model: 'now', earlier_model: 'before' })).toBe(OWN_LINE);
    expect(sayAgainLine({ source: 'generated', generator_model: 'now', earlier_model: 'before' })).toBeNull();
  });
});
