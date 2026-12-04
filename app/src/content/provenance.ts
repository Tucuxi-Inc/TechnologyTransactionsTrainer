import type { Provenance } from './schema.ts';

/**
 * The sentence a learner sees about where a card came from: its name, what its origin and any additions by a
 * model say, and whether an expert has reviewed it. Every screen calls this and none builds the sentence itself.
 * `model_additions` and `reviewed` only label; nothing is gated on them.
 */
export function sourceLine(card: { kind: 'habit' | 'topic'; name: string; provenance: Provenance }): string {
  const { origin, reviewed, model_additions } = card.provenance;
  const parts = [`From the ${card.kind} card ${card.name}.`];
  if (model_additions === true && origin === 'expert_work') parts.push('From an expert in technology transactions, with additions by an AI model.');
  if (model_additions === true && origin === 'research') parts.push('From published research, with additions by an AI model.');
  if (!reviewed) parts.push('Draft, not yet reviewed by an expert.');
  return parts.join(' ');
}
