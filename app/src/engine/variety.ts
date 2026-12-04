import type { Scenario } from '@/content/schema';

/** Settings a written scenario may be placed in. Generic names only. */
export const INDUSTRIES: readonly string[] = [
  'fintech startup', 'enterprise SaaS company', 'healthtech platform',
  'edtech company', 'e-commerce marketplace', 'cybersecurity vendor',
  'AI/ML startup', 'gaming company', 'logistics platform', 'HR tech company',
  'real estate tech', 'legal tech company', 'media streaming service',
  'IoT platform', 'cloud infrastructure provider',
];

/** The kinds of deal a written scenario may be about. */
export const DEAL_TYPES: readonly string[] = [
  'SaaS vendor agreement', 'API integration partnership', 'data licensing deal',
  'white-label licensing', 'joint venture', 'technology acquisition',
  'strategic partnership', 'OEM agreement', 'reseller arrangement',
  'data processing agreement', 'co-development agreement', 'platform integration',
  'enterprise software license', 'consulting services agreement',
];

/** What each kind of case is, in one plain line. */
export const KINDS: Record<Scenario['kind'], string> = {
  routine: 'A case that goes the usual way.',
  breaks_usual: 'A case where the usual approach would not work, and something in the facts gives that away.',
  contrast_pair: 'A case that looks like an earlier one at first and should be treated differently because of one fact.',
  too_little_info: 'A case where counsel has too little information and still has to act.',
  stakes: 'A case where a mistake would be costly or hard to undo.',
};

/** The angles a question can come from. One per target, so none repeats within a scenario. */
export const LENSES = ['stakes', 'assumptions', 'adversary', 'evidence', 'depth', 'audience'] as const;
export type Lens = (typeof LENSES)[number];

/** An angle a point's question can take on the situation: a side of it to look at, never a critique of an answer. */
export const LENS_LINE: Record<Lens, string> = {
  stakes: 'what is at risk here, for whom, and how hard it would be to undo',
  assumptions: 'what the request takes for granted that may not be true',
  adversary: 'how the other side sees this and what they would push for',
  evidence: 'what is actually known here, how it is known, and what is only claimed',
  depth: 'how far this needs to be taken before a decision can be made',
  audience: 'who needs this answered, and what they need first',
};

/** First names for the colleague who asks. */
export const COLLEAGUE_NAMES: readonly string[] = [
  'Mateo', 'Aisha', 'Kenji', 'Lucia', 'Tomas', 'Amara', 'Ravi', 'Elena',
  'Malik', 'Ingrid', 'Hiroshi', 'Nadia', 'Diego', 'Fatima', 'Jonas', 'Mei',
  'Kwame', 'Sofia', 'Arjun', 'Leila', 'Emeka', 'Hana', 'Marco', 'Yusuf',
];

/** Business roles for the colleague who asks. */
export const COLLEAGUE_ROLES: readonly string[] = [
  'Head of Sales', 'VP Partnerships', 'Product Manager', 'Procurement Lead',
  'Finance Director', 'Customer Success Lead', 'Head of Operations', 'Account Executive',
  'Chief Revenue Officer', 'Engineering Manager', 'Marketing Director', 'Deal Desk Manager',
];
