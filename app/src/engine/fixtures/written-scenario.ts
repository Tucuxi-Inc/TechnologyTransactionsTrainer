// A test helper, imported by tests only: a scenario as a model would have written it and the store would
// keep it, built from the frozen test content's Friday signature scenario so the scripted replies the
// session tests already use fit it. It takes nothing from the generator.
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { rawTestContent } from '@/test-content';

/**
 * Friday signature, cloned, with a new id, `source: 'generated'`, `generator_model: 'scripted-model'`,
 * `reviewed: false`, no press on any point and no sample. It passes ScenarioSchema and content.check.
 */
export function writtenScenario(id = 'g-test-1'): Scenario {
  const raw = rawTestContent().scenarios.find((s) => (s as { id?: string }).id === 'friday-signature');
  if (!raw) throw new Error('the frozen test content has no friday-signature scenario');
  const copy = structuredClone(raw) as Record<string, unknown> & { points: Record<string, unknown>[] };
  delete copy.sample;
  for (const p of copy.points) delete p.press;
  return ScenarioSchema.parse({ ...copy, id, source: 'generated', generator_model: 'scripted-model', reviewed: false });
}
