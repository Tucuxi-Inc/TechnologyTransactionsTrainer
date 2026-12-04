// Frozen content for the app's tests. Reviewed content can replace the bundled cards and scenarios
// without changing what any test quotes. The raw form and the marker live in ./raw.ts.
// Top level holds only imports, re-exports and function declarations: nothing runs on import.
//
// The JSON in ./cards and ./scenarios is a frozen copy of the drafts the tests were written against.
// Never change its content. When the card or scenario format gains a required field, make the same
// format edit here and in the public cards/ and scenarios/ files.
import { compactOf } from '@/content/compact';
import type { DepthIndex, DepthProseByHabit } from '@/content/depth';
import { loadContent } from '@/content/load';
import type { Content } from '@/content/load';
import { depthFrom } from '@/content/orchestration-index';
import { CardSchema } from '@/content/schema';
import { orchestrationCardsOf } from '@/content/trigger-marks';
import { rawTestContent, rawTestOrchestration } from './raw';

export { rawTestContent, rawTestOrchestration, TEST_CONTENT_MARKER } from './raw';

/** The depth index and prose of the frozen orchestration file, checked against the frozen cards. Throws if it fails its check. */
export function testDepth(): { index: DepthIndex; prose: DepthProseByHabit } {
  const compact = (rawTestContent().cards as unknown[]).map((c) => compactOf(CardSchema.parse(c), ''));
  const { index, prose, problems } = depthFrom(rawTestOrchestration(), orchestrationCardsOf(compact));
  if (problems.length > 0) throw new Error(`the frozen test orchestration file fails its check:\n${problems.join('\n')}`);
  return { index, prose };
}

/** The frozen content, loaded whole, with the depth index and prose of its orchestration file. */
export function testContent(): Content {
  const { index, prose } = testDepth();
  return loadContent(rawTestContent(), { depth: index, depthProse: prose });
}
