// A habit's or a topic's card in full, from the card as fetched: each section under its heading (M64 to M76), and a habit's three
// levels under the existing rung names. Plain data in, text out: no text box, no call, and nothing of the card's provenance
// (its source line is the panel's, from the compact entry; a source skill is never shown).
import { useId, type ReactNode } from 'react';
import type { Card } from '@/content/schema';
import { RUNG_NAME } from '@/engine/ladder';
import {
  CARD_CHECK_QUESTIONS,
  CARD_EXAMPLES,
  CARD_KEY_IDEAS,
  CARD_PITFALLS,
  CARD_TERMS,
  CARD_USUAL_POSITIONS,
  CARD_WHAT_IT_IS,
  CARD_WHAT_TO_ASK,
  CARD_WHAT_TO_LOOK_FOR,
  CARD_WHEN_NOT_TO,
  CARD_WHEN_TO_USE,
  CARD_WHY_BUSINESS_CARES,
  CARD_WRONG_TURNS,
} from '@/ui/copy-batch-5';

/** One section under its heading: a region named by the heading, so a screen reader can move by it. */
export function CardSection({ heading, children }: { heading: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mb-4">
      <h3 id={id} className="mb-1 font-semibold">
        {heading}
      </h3>
      {children}
    </section>
  );
}

/** A section of items, or nothing when the card has none (a map-depth habit may hold empty lists). */
function Items({ heading, items }: { heading: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <CardSection heading={heading}>
      <ul className="list-disc pl-5">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </CardSection>
  );
}

const pitfall = (p: { sign: string; remedy: string }) => `${p.sign}: ${p.remedy}`;

export function WholeCard({ card }: { card: Card }) {
  if (card.kind === 'topic') {
    return (
      <div data-whole-card={card.id}>
        <CardSection heading={CARD_WHAT_IT_IS}>
          <p>{card.what_it_is}</p>
        </CardSection>
        <CardSection heading={CARD_WHY_BUSINESS_CARES}>
          <p>{card.why_business_cares}</p>
        </CardSection>
        <Items heading={CARD_USUAL_POSITIONS} items={card.usual_positions} />
        <Items heading={CARD_WHAT_TO_ASK} items={card.what_to_ask} />
        <Items heading={CARD_PITFALLS} items={card.pitfalls.map(pitfall)} />
        <Items heading={CARD_CHECK_QUESTIONS} items={card.check_questions} />
        <CardSection heading={CARD_TERMS}>
          <dl>
            {card.glossary.map((g, i) => (
              <div key={i} className="mb-1">
                <dt className="font-semibold">{g.term}</dt>
                <dd className="pl-4">{g.meaning}</dd>
              </div>
            ))}
          </dl>
        </CardSection>
      </div>
    );
  }
  return (
    <div data-whole-card={card.id}>
      <Items heading={CARD_WHEN_TO_USE} items={card.when_to_use} />
      <Items heading={CARD_WHEN_NOT_TO} items={card.when_not} />
      <Items heading={CARD_KEY_IDEAS} items={card.key_ideas} />
      <Items heading={CARD_WRONG_TURNS} items={card.misconceptions} />
      <Items heading={CARD_WHAT_TO_LOOK_FOR} items={card.criteria.map((c) => c.statement)} />
      <Items heading={CARD_EXAMPLES} items={card.examples} />
      <Items heading={CARD_PITFALLS} items={card.pitfalls.map(pitfall)} />
      {(['novice', 'competent', 'expert'] as const).map((rung) => (
        <CardSection key={rung} heading={RUNG_NAME[rung]}>
          <p>{card.levels[rung]}</p>
        </CardSection>
      ))}
    </div>
  );
}
