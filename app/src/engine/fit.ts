import { z } from 'zod';
import type { Content } from '@/content/load';
import { assemble } from '@/engine/budget';
import { anchorLine, statementWhen, STATEMENT_MAX } from '@/engine/generate-checks';
import { lessTarget, statementProse, tidy } from '@/engine/generate-shape';
import { depthBlockOf } from '@/engine/less-point';
import type { GeneratePlan } from '@/engine/picker';
import { fit as cutTo } from '@/engine/prompts';
import { DEAL_TYPES } from '@/engine/variety';

/**
 * The fit of the deal type and the topic to a statement that does less: one small call, made before the situation is written, for a
 * plan with such a statement and no flip. The writer is given the statement, what the session is about, the app's list of deal types and
 * the topics on offer, and chooses one of each. The device checks both are on the lists (`fitProblems`); what is chosen replaces the plan's
 * drawn deal type and first topic (`withFit`). Nothing here calls a model.
 */

/** The most topics offered, the plan's own drawn one first. */
export const FIT_TOPICS_MAX = 6;
/** The longest a topic's name is given, as card names are elsewhere. */
export const FIT_NAME_MAX = 80;
/** The size of a fit reply the engine asks for: two short values. */
export const FIT_MAX_TOKENS = 300;
/** The longest a value in a reply may be and still parse; a longer one is unusable. */
const VALUE_MAX = 200;
/** The longest a refused value is quoted when it is told back. */
const QUOTED_MAX = 80;

const value = () => z.string().overwrite(tidy).max(VALUE_MAX);
/** The reply when topics are on offer: the keys in the order the prompt shows them. */
export const FitSchema = z.object({ deal_type: value(), topic: value() });
/** The reply when no topic is on offer: the deal type alone. */
export const FitDealSchema = z.object({ deal_type: value() });
export type FitReply = { deal_type: string; topic?: string };

/** Short, stable phrases of the fit prompt, so a test can pin that it carries each. */
export const FIT_KEYS = {
  about: 'What the scenario is about: ',
  statement: 'The statement. When: ',
  does: 'What counsel still does: ',
  instead: 'What counsel does instead: ',
  both: 'Choose the deal type and the topic in which both of these hold: what the scenario is about arises there, and the statement would be true there',
  bothDeal: 'Choose the deal type in which both of these hold: what the scenario is about arises there, and the statement would be true there',
  exact: 'Write each value exactly as it is in its list',
  dealHead: 'Deal types:',
  topicHead: 'Topics:',
} as const;

const intro = 'You choose the setting of one training scenario for a lawyer learning to advise on technology deals. A statement says when an experienced counsel does less than the whole habit. Another step writes the situation afterward, and an app checks your choice against the lists.';

/** The role of the fit call: with topics on offer the reply has two keys, without any it has the deal type alone. */
export const fitRole = (withTopic: boolean): string => [
  intro,
  'Reply with JSON only, in exactly this shape:',
  ...(withTopic
    ? ['{ "deal_type": "<one deal type from the list, exactly as written>",', '  "topic": "<one topic from the list, exactly as written>" }']
    : ['{ "deal_type": "<one deal type from the list, exactly as written>" }']),
  'Rules:',
  `- ${withTopic ? FIT_KEYS.both : FIT_KEYS.bothDeal}.`,
  `- Choose from the lists only. ${FIT_KEYS.exact}.`,
  '- Do not write the situation.',
].join('\n');

export interface FitOffer {
  /** The statement's words and what counsel does, as the prompt gives them. */
  when: string;
  call: { label: string; text: string };
  /** What the session is about: the anchor's line, as the situation prompt gives it; null where the card had none. */
  about: string | null;
  dealTypes: readonly string[];
  /** The topics on offer, the plan's own first, by id and the name the prompt gives. Empty: the deal type alone is asked for. */
  topics: { id: string; name: string }[];
}

/** Whether a plan is given a fit call: it has a statement that does less, a context and no flip. */
export const fitDue = (plan: GeneratePlan): boolean => plan.context !== undefined && plan.flip === undefined && lessTarget(plan)?.depth !== undefined;

/**
 * The topics on offer for a plan: its own drawn topic, then the topics the card index names for the statement's habit and for the anchor,
 * each once, only those whose cards the content holds, and at most `FIT_TOPICS_MAX`.
 */
export function fitTopics(plan: GeneratePlan, content: Pick<Content, 'index' | 'topics'>): { id: string; name: string }[] {
  const held = new Map(content.topics().map((t) => [t.id, t.name]));
  const entries = content.index().entries;
  const habit = lessTarget(plan)?.habit;
  const named = [habit, plan.anchor].flatMap((h) => [...(entries.find((e) => e.id === h)?.topics ?? [])]);
  const out: { id: string; name: string }[] = [];
  for (const id of [...(plan.topics[0] === undefined ? [] : [plan.topics[0]]), ...named]) {
    const name = held.get(id);
    if (name === undefined) continue;
    const shown = cutTo(name.trim(), FIT_NAME_MAX);
    if (out.some((o) => o.id === id || o.name === shown)) continue;
    out.push({ id, name: shown });
    if (out.length === FIT_TOPICS_MAX) break;
  }
  return out;
}

/** What a fit call is given for a plan that is due one (`fitDue`); throws, as the situation prompt does, where the content lacks the words. */
export function fitOffer(plan: GeneratePlan, content: Content, id: string): FitOffer {
  const depth = lessTarget(plan)?.depth;
  const when = statementWhen(plan, content);
  if (depth === undefined || when === null) throw new Error('the plan has no statement that does less');
  const d = depthBlockOf(depth, statementProse(content, depth.statement));
  const call = d.level === 'lightly' ? { label: FIT_KEYS.does, text: cutTo(d.does, STATEMENT_MAX) } : { label: FIT_KEYS.instead, text: cutTo(d.insteadSays, 80) };
  return { when, call, about: anchorLine(plan, content, id), dealTypes: DEAL_TYPES, topics: fitTopics(plan, content) };
}

/** The fit prompt's parts: the role, the lists as the card, and the statement and what the session is about as the scenario. */
export function fitParts(offer: FitOffer): Parameters<typeof assemble>[0] {
  return {
    role: fitRole(offer.topics.length > 0),
    card: [FIT_KEYS.dealHead, ...offer.dealTypes.map((t) => `- ${t}`), ...(offer.topics.length > 0 ? ['', FIT_KEYS.topicHead, ...offer.topics.map((t) => `- ${t.name}`)] : [])].join('\n'),
    scenario: [...(offer.about === null ? [] : [`${FIT_KEYS.about}${offer.about}`]), `${FIT_KEYS.statement}${offer.when}`, `${offer.call.label}${offer.call.text}`].join('\n'),
  };
}

export const fitPrompt = (offer: FitOffer) => assemble(fitParts(offer));

/** What the device found wrong with a fit reply: a value not on its list, each as the model is told it. */
export interface FitFinding { path: 'deal_type' | 'topic'; problem: string; says: string }

const listed = (path: FitFinding['path']) => (path === 'deal_type' ? 'deal types' : 'topics');

/** The values of a reply that are not on their lists, compared exactly after the usual tidying of white space. */
export function fitProblems(reply: FitReply, offer: FitOffer): FitFinding[] {
  const out: FitFinding[] = [];
  const miss = (path: FitFinding['path'], said: string) => out.push({
    path, problem: `${path}: "${said}" is not on the list of ${listed(path)} given`,
    says: `"${cutTo(said, QUOTED_MAX)}" is not one of the ${listed(path)} listed; choose one from the list, written exactly as it is there`,
  });
  const deal = tidy(reply.deal_type);
  if (!offer.dealTypes.some((t) => tidy(t) === deal)) miss('deal_type', deal);
  if (offer.topics.length > 0) {
    const topic = tidy(reply.topic ?? '');
    if (!offer.topics.some((t) => tidy(t.name) === topic)) miss('topic', topic);
  }
  return out;
}

/** What a clean reply chose: the deal type as the list writes it, and the topic's card id. */
export function fitChoice(reply: FitReply, offer: FitOffer): { dealType: string; topic?: string } {
  const deal = offer.dealTypes.find((t) => tidy(t) === tidy(reply.deal_type))!;
  const topic = offer.topics.find((t) => tidy(t.name) === tidy(reply.topic ?? ''));
  return { dealType: deal, ...(topic === undefined ? {} : { topic: topic.id }) };
}

/** The plan with the choice in it: the deal type, and the topic in place of the first (any further topics stay). */
export function withFit(plan: GeneratePlan, chosen: { dealType: string; topic?: string }): GeneratePlan {
  const topics = chosen.topic === undefined ? plan.topics : [chosen.topic, ...plan.topics.slice(1).filter((t) => t !== chosen.topic)];
  return { ...plan, dealType: chosen.dealType, topics: [...topics] };
}

/**
 * A choice carried on a situation, checked again where it is used: the deal type must be on the app's list, the topic must be one the
 * content holds. A value that fails is dropped, and the plan's drawn one stands for it; null where neither holds.
 */
export function carriedFit(fitted: { deal_type?: unknown; topic?: unknown } | undefined, content: Pick<Content, 'topics'>): { dealType?: string; topic?: string } | null {
  if (fitted === undefined || fitted === null || typeof fitted !== 'object') return null;
  const dealType = typeof fitted.deal_type === 'string' ? DEAL_TYPES.find((t) => t === fitted.deal_type) : undefined;
  const topic = typeof fitted.topic === 'string' ? content.topics().find((t) => t.id === fitted.topic)?.id : undefined;
  return dealType === undefined && topic === undefined ? null : { ...(dealType === undefined ? {} : { dealType }), ...(topic === undefined ? {} : { topic }) };
}

/** The plan with a carried choice applied (`carriedFit`); the plan as it was where none holds. */
export function withCarriedFit(plan: GeneratePlan, fitted: { deal_type?: unknown; topic?: unknown } | undefined, content: Pick<Content, 'topics'>): GeneratePlan {
  const carried = carriedFit(fitted, content);
  if (carried === null || !fitDue(plan)) return plan;
  return withFit(plan, { dealType: carried.dealType ?? plan.dealType, ...(carried.topic === undefined ? {} : { topic: carried.topic }) });
}

/** What one fit call (with its re-ask) came to, reported once through `GenerateOptions.onFit`: how many calls, what was chosen and whether the drawn ones stood. */
export interface FitReport {
  /** Calls made, the re-ask included. */
  asked: number;
  /** A reply had a value not on its list and was asked for again once. */
  reasked: boolean;
  /** What was chosen, the topic as its card id; null where the drawn ones stood. */
  chose: { deal_type: string; topic?: string } | null;
  /** The drawn deal type and first topic stood for the choice. */
  stood: boolean;
  /** The plan's own deal type and first topic, as the picker drew them. */
  drawn: { deal_type: string; topic?: string };
  /** Why the drawn ones stood. */
  why?: 'off_list' | 'unusable' | 'truncated';
}
