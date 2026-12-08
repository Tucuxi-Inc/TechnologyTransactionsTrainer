// The areas and the counsel's questions a triage is swept against (draft triage, Task 7; spec §6.4). A product document or question uses
// the questions experienced product counsel asks of a plan, each in one area and each applying to a setting (every product, consumer,
// business, or a named sector); a draft agreement uses the agreement's own areas as the things it can leave out. The mentor's hidden
// reading asks about every topic of the lens; `topicsFor` chooses the ones the triage's context makes matter. Engine code: it imports no UI.
import { productLens, SECTORS, type Audience, type ProductContext, type Triage } from './types';

export const DRAFT_KINDS = ['scope', 'money', 'term_and_exit', 'liability', 'warranties', 'ip', 'data', 'confidentiality', 'people', 'disputes', 'compliance', 'other'] as const;
export const PRODUCT_KINDS = ['privacy', 'security', 'consumer', 'ip', 'content', 'commercial', 'regulatory', 'other'] as const;

export type Sector = (typeof SECTORS)[number];

/**
 * One of the counsel's questions, or one of an agreement's areas. `label` is the topic's id, the key the UI looks its words up by in
 * copy-batch-13 (PRODUCT_TOPIC_LABELS, DRAFT_TOPIC_LABELS; R26). `applies`: every setting, an audience's own, or a named sector's.
 */
export interface Topic { id: string; area: string; label: string; applies: 'all' | Audience | Sector }

const topic = (id: string, area: string, applies: Topic['applies'] = 'all'): Topic => ({ id, area, label: id, applies });

/** The sectors with rules of their own: every SECTORS id but `general` and `other`. */
const NAMED_SECTORS = SECTORS.filter((s) => s !== 'general' && s !== 'other');

/** The counsel's questions for a product document or question (spec §6.4): the lead's examples first, then the design session's. */
export const PRODUCT_TOPICS: readonly Topic[] = [
  topic('data_collected', 'privacy'),
  topic('data_stored', 'security'),
  topic('data_used', 'privacy'),
  topic('data_shared', 'privacy'),
  topic('notice_permission', 'privacy'),
  topic('data_protected', 'security'),
  topic('messaging_consent', 'consumer'),
  topic('built_on', 'ip'),
  topic('vendors', 'commercial'),
  topic('claims', 'consumer'),
  topic('automated_decisions', 'regulatory'),
  topic('accessibility', 'regulatory'),
  topic('running_cost', 'commercial'),
  topic('children', 'privacy', 'consumer'),
  topic('user_content', 'content', 'consumer'),
  topic('payments_cancellation', 'consumer', 'consumer'),
  topic('customer_demands', 'commercial', 'business'),
  topic('existing_terms', 'commercial', 'business'),
  ...NAMED_SECTORS.map((s) => topic(`sector_${s}`, 'regulatory', s)),
];

/** A draft agreement's areas, as the things a draft can leave out: one per DRAFT_KINDS id but `other`. */
export const DRAFT_TOPICS: readonly Topic[] = DRAFT_KINDS.filter((k) => k !== 'other').map((k) => topic(k, k));

/**
 * One line per topic, for the hidden reading's prompt only: never shown to the learner, and never sent to the coach (which names a topic
 * by `TOPIC_PHRASES`). A product topic is put as the counsel's question, so that "answers" reads as stating the answer to it (spec §6.4;
 * the silences fix).
 */
export const TOPIC_GLOSSES: Readonly<Record<string, string>> = {
  data_collected: 'What data does it collect?',
  data_stored: 'Where is the data stored, and for how long?',
  data_used: 'How is the data used?',
  data_shared: 'Who is the data given or sold to?',
  notice_permission: 'What are users told, and what permission is obtained from them?',
  data_protected: 'What protects the data?',
  messaging_consent: 'What permission is obtained to send texts, calls or marketing email?',
  built_on: 'What code, content, data or marks of others does it use, and who owns what users create?',
  vendors: 'Which vendors does it depend on, and on what terms?',
  claims: 'What does it promise or claim to users?',
  automated_decisions: 'What decisions about people does it make automatically?',
  accessibility: 'Is it accessible?',
  running_cost: 'What do its obligations cost to run?',
  children: 'Can children use it?',
  user_content: 'What can users post, and how is it moderated?',
  payments_cancellation: 'How do payments, subscriptions and cancellation work?',
  customer_demands: "What will business customers demand on data terms, security, service levels and liability?",
  existing_terms: 'Does it fit the terms customers already signed?',
  ...Object.fromEntries(NAMED_SECTORS.map((s) => [`sector_${s}`, `Which ${s} rules apply to it?`])),
  scope: 'what is delivered, and the specs',
  money: 'fees, payment and price changes',
  term_and_exit: 'term, renewal, termination and exit',
  liability: 'caps, exclusions and indemnities',
  warranties: 'warranties and disclaimers',
  ip: 'who owns what, and licenses',
  data: 'data use, protection and return',
  confidentiality: 'confidential information',
  people: 'staff, subcontractors and non-solicitation',
  disputes: 'governing law, venue and disputes',
  compliance: 'laws, audits and regulators',
};

/**
 * A product topic's name as a phrase: the coach's words for it, as they were before the hidden reading's glosses became questions. The
 * coach sends it as the topic at 'name' and checks a 'kind' or 'ask' question against it. A draft topic's gloss is its phrase
 * (`topicPhrase`).
 */
export const TOPIC_PHRASES: Readonly<Record<string, string>> = {
  data_collected: 'what data it collects',
  data_stored: 'where data is stored, and for how long',
  data_used: 'how the data is used',
  data_shared: 'who data is given or sold to',
  notice_permission: 'what users are told, and what permission is obtained',
  data_protected: 'what protects the data',
  messaging_consent: 'permission to send texts, calls or marketing email',
  built_on: "others' code, content, data or marks it uses; who owns what users create",
  vendors: 'vendors it depends on, and on what terms',
  claims: 'what it promises or claims to users',
  automated_decisions: 'automated decisions about people',
  accessibility: 'whether it is accessible',
  running_cost: 'what its obligations cost to run',
  children: 'whether children can use it',
  user_content: 'what users can post, and moderation',
  payments_cancellation: 'payments, subscriptions and cancellation',
  customer_demands: "business customers' demands: data terms, security, service levels, liability",
  existing_terms: 'fit with the terms customers already signed',
  ...Object.fromEntries(NAMED_SECTORS.map((s) => [`sector_${s}`, `${s} rules`])),
};

/** The coach's words for a topic: its phrase, or a draft topic's gloss. */
export const topicPhrase = (id: string): string | undefined => TOPIC_PHRASES[id] ?? TOPIC_GLOSSES[id];

/** Every topic of the triage's lens, whatever its context: what the hidden reading asks about. */
export const lensTopics = (t: Pick<Triage, 'kind'>): readonly Topic[] => (productLens(t) ? PRODUCT_TOPICS : DRAFT_TOPICS);

/** The areas of the triage's lens: the learner files an issue or a gap under one, and the hidden reading tags an area with one. */
export const kindsFor = (t: Pick<Triage, 'kind'>): readonly string[] => (productLens(t) ? PRODUCT_KINDS : DRAFT_KINDS);

/** Whether a product topic applies to this context: every product's, the audience's own ('both' takes both), and the sector's own. */
function applies(x: Topic, c: ProductContext | null): boolean {
  if (x.applies === 'all') return true;
  if (c === null) return false;
  if (x.applies === 'consumer' || x.applies === 'business') return c.audience === x.applies || c.audience === 'both';
  if (x.applies === 'both') return false;
  return c.sector === x.applies;
}

/**
 * The topics that matter for this triage. A draft: every agreement area. A product document or question: the counsel's questions that
 * apply to its context; with no product context yet, only those for every product.
 */
export function topicsFor(t: Pick<Triage, 'kind' | 'context'>): readonly Topic[] {
  if (!productLens(t)) return DRAFT_TOPICS;
  const c = t.context !== null && 'audience' in t.context ? t.context : null;
  return PRODUCT_TOPICS.filter((x) => applies(x, c));
}
