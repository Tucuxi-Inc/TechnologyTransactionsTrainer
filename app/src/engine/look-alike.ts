import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { tidy } from '@/engine/generate-shape';
import type { Colleague } from '@/engine/generate-shape';
import type { GeneratePlan } from '@/engine/picker';

/**
 * A look-alike as the earlier situation written again with one circumstance changed: the cast it keeps (the company, the other side
 * and the colleague of the earlier scenario) and the guard on what may be given to a writer.
 */

/**
 * Whether an earlier scenario's text may be placed in a writer's prompt: never a scenario of the learner's own, whose words are theirs.
 * The same rule as `mayHold` (ui/session/sessionContent.ts), restated where the earlier text enters a prompt.
 */
export const mayGive = (s: Pick<Scenario, 'source'>): boolean => s.source !== 'own';

/** The earlier scenario the content holds under `id` and may be given to a writer; null when none is held, or it is the learner's own. */
export function earlierOf(content: Pick<Content, 'scenario'>, id: string | null | undefined): Scenario | null {
  if (!id) return null;
  try {
    const s = content.scenario(id);
    return mayGive(s) ? s : null;
  } catch {
    return null;
  }
}

/** Whether a recorded name is one: set, and not white space only. The one test the picker's flip and the writer's cast share. */
export const recordsName = (name: string | undefined): boolean => tidy(name ?? '') !== '';

/**
 * Whether a look-alike can keep this scenario's cast: it may be given to a writer (`mayGive`) and records a company, an other side and a
 * deal type (`recordsName`). The picker takes a flip only on such a scenario, and `castOf` builds the cast only from one.
 */
export const recordsCast = (s: Pick<Scenario, 'source' | 'company' | 'other_side' | 'deal_type'>): boolean =>
  mayGive(s) && recordsName(s.company) && recordsName(s.other_side) && recordsName(s.deal_type);

/** What a look-alike keeps of its earlier scenario: its company, other side, deal type and colleague, each as recorded (tidied). */
export interface Cast { earlier: Scenario; company: string; otherSide: string; dealType: string; colleague: Colleague }

/**
 * The cast of a plan with a flip whose earlier scenario is held, may be given, and records its company, other side and deal type;
 * null otherwise (the plan is then written as a contrast pair was before). The colleague is the earlier scenario's, from its stored ask.
 */
export function castOf(plan: Pick<GeneratePlan, 'flip' | 'contrastWith'>, content: Pick<Content, 'scenario'>): Cast | null {
  if (plan.flip === undefined) return null;
  const earlier = earlierOf(content, plan.contrastWith);
  if (earlier === null || !recordsCast(earlier)) return null;
  return {
    earlier, company: tidy(earlier.company!), otherSide: tidy(earlier.other_side!), dealType: tidy(earlier.deal_type!),
    colleague: { name: earlier.ask.name, role: earlier.ask.role },
  };
}
