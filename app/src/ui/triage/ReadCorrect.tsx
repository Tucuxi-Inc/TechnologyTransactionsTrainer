import { useId, useRef, useState } from 'react';
import type { DocSection } from '@/engine/triage/sections';
import type { ProductContext, Triage } from '@/engine/triage/types';
import {
  ADD_PARTY, AGREEMENT_KIND_LABEL, FACTS_LABEL, KIND_LABEL, KIND_NAMES, KIND_SWITCH_LINE, PART_SECTIONS, PARTIES_LABEL, PARTS_LABEL, PARTY_NAME_LABEL,
  PARTY_NEEDED, PARTY_ROLE_LABEL, PRODUCT_LABEL, READ_AI_LINE, READ_HEADING_DOCUMENT, READ_HEADING_QUESTION, TO_CONTEXT,
} from '@/ui/copy-batch-13';
import { FACT_BOX, PARTY_GROUP } from '@/ui/copy-batch-14';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { READ_AI_LINE as QUESTION_AI_LINE } from '@/ui/own/OwnRead';
import { PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { productContextFrom } from './newTriage';

type Reading = NonNullable<Triage['reading']>;
type Parts = { title: string; sections: string[] }[];
type Party = { name: string; role: string };

const BOX = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };
const INPUT = `w-full rounded p-2 ${FOCUS}`;

/**
 * A part's place in the document as the document gives it: each section's own clause number, or, where the document has none, its
 * heading. Never a section's id or its place in the list.
 */
export function partRefs(sections: readonly DocSection[], ids: readonly string[]): string {
  const byId = new Map(sections.map((s) => [s.id, s]));
  return ids
    .map((id) => byId.get(id))
    .filter((s): s is DocSection => s !== undefined)
    .map((s) => s.number ?? s.heading)
    .join(', ');
}

/** An agreement needs at least one party with a name before the context step. */
const needsParty = (r: Reading): boolean => 'parties' in r && !r.parties.some((p) => p.name.trim() !== '');

/**
 * Read and correct (spec §6.2): what the mentor took the document to be (a draft agreement: its kind and parties; a product document:
 * the product or feature), and its main parts, each tied to the document's own section numbers; or, for a typed question, its facts one
 * by one. Every field is the learner's to correct, and each change is saved as they go (`onSave`). At the read step a switch lets the
 * learner change the kind: the reading takes the other kind's shape (an agreement keeps its parts and gives up its parties; a product
 * document becomes an agreement that needs a party), and nothing is sent. From the context step on, the kind is fixed.
 */
export function ReadCorrect({ triage, onSave, onNext }: { triage: Triage; onSave: (t: Triage) => void; onNext: (t: Triage) => void }) {
  const [t, setT] = useState(triage);
  const ids = { kind: useId(), needed: useId(), ai: useId() };
  // What each kind held, so switching back gives it back in this sitting (the product's name and words, the agreement and parties).
  const memory = useRef<{ product: string; agreement: string; parties: Party[]; fromDoc: ProductContext['fromDoc'] }>({
    product: t.reading && 'product' in t.reading ? t.reading.product : '',
    agreement: t.reading && 'agreement' in t.reading ? t.reading.agreement : '',
    parties: t.reading && 'parties' in t.reading ? t.reading.parties : [],
    fromDoc: t.context && 'fromDoc' in t.context ? t.context.fromDoc : {},
  });
  const reading = t.reading;
  if (!reading) return null;

  const change = (next: Triage) => {
    const stamped = { ...next, updatedAt: Date.now() };
    setT(stamped);
    onSave(stamped);
  };
  const setReading = (r: Reading) => change({ ...t, reading: r });

  const switchTo = (kind: 'draft' | 'product') => {
    if (kind === t.kind || t.step !== 'read' || 'facts' in reading) return;
    const parts = reading.parts;
    if (kind === 'draft' && 'product' in reading) {
      memory.current.product = reading.product;
      if (t.context && 'fromDoc' in t.context) memory.current.fromDoc = t.context.fromDoc;
      const m = memory.current;
      return change({ ...t, kind, reading: { agreement: m.agreement, parties: m.parties, parts }, context: null });
    }
    if (kind === 'product' && 'agreement' in reading) {
      memory.current.agreement = reading.agreement;
      memory.current.parties = reading.parties;
      const m = memory.current;
      return change({ ...t, kind, reading: { product: m.product, parts }, context: productContextFrom(m.fromDoc) });
    }
  };

  const next = () => {
    if (needsParty(reading)) return;
    onNext({ ...t, step: 'context', updatedAt: Date.now() });
  };

  const sections = 'sections' in t.source ? t.source.sections : [];
  const setParts = (parts: Parts) => setReading({ ...reading, parts } as Reading);
  const blocked = needsParty(reading);

  if ('facts' in reading) {
    return (
      <section style={{ fontFamily: 'var(--font-ui)' }}>
        <FocusHeading className="mb-2 text-2xl">{READ_HEADING_QUESTION}</FocusHeading>
        <p id={ids.ai} className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
          {QUESTION_AI_LINE}
        </p>
        {reading.restated !== '' && <p className="mb-4">{reading.restated}</p>}
        <fieldset className="mb-6">
          <legend className="mb-2 font-semibold">{FACTS_LABEL}</legend>
          <div className="grid gap-2">
            {reading.facts.map((f, i) => (
              <input
                key={i}
                aria-label={FACT_BOX(i + 1)}
                value={f}
                onChange={(e) => setReading({ ...reading, facts: reading.facts.map((x, j) => (j === i ? e.target.value : x)) })}
                className={INPUT}
                style={BOX}
              />
            ))}
          </div>
        </fieldset>
        <button type="button" onClick={next} className={PRIMARY_CLASS} style={PRIMARY}>
          {TO_CONTEXT}
        </button>
      </section>
    );
  }

  const fixed = t.step !== 'read';
  return (
    <section style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-2 text-2xl">{READ_HEADING_DOCUMENT}</FocusHeading>
      <p id={ids.ai} className="mb-5 text-sm" style={{ color: 'var(--muted)' }}>
        {READ_AI_LINE}
      </p>

      {t.kind !== 'question' &&
        (fixed ? (
          <p className="mb-5">
            <span className="font-semibold">{KIND_LABEL}</span> <span>{KIND_NAMES[t.kind]}</span>
          </p>
        ) : (
          <div role="radiogroup" aria-labelledby={ids.kind} className="mb-5">
            <p id={ids.kind} className="mb-1 font-semibold">
              {KIND_LABEL}
            </p>
            <div className="flex flex-wrap gap-4">
              {(['draft', 'product'] as const).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="radio" name={ids.kind} checked={t.kind === k} onChange={() => switchTo(k)} className={FOCUS} />
                  {KIND_NAMES[k]}
                </label>
              ))}
            </div>
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
              {KIND_SWITCH_LINE}
            </p>
          </div>
        ))}

      {'agreement' in reading ? (
        <>
          <label className="mb-5 block">
            <span className="mb-1 block font-semibold">{AGREEMENT_KIND_LABEL}</span>
            <input value={reading.agreement} onChange={(e) => setReading({ ...reading, agreement: e.target.value })} className={INPUT} style={BOX} />
          </label>
          <h3 className="mb-2 font-semibold">{PARTIES_LABEL}</h3>
          <div className="mb-2 grid gap-3">
            {reading.parties.map((p, i) => {
              const set = (party: Party) => setReading({ ...reading, parties: reading.parties.map((x, j) => (j === i ? party : x)) });
              return (
                <fieldset key={i} className="rounded p-3" style={{ border: '1px solid var(--line)' }}>
                  <legend className="px-1 text-sm">{PARTY_GROUP(i + 1)}</legend>
                  <label className="mb-2 block">
                    <span className="block text-sm">{PARTY_NAME_LABEL}</span>
                    <input value={p.name} onChange={(e) => set({ ...p, name: e.target.value })} className={INPUT} style={BOX} />
                  </label>
                  <label className="block">
                    <span className="block text-sm">{PARTY_ROLE_LABEL}</span>
                    <input value={p.role} onChange={(e) => set({ ...p, role: e.target.value })} className={INPUT} style={BOX} />
                  </label>
                </fieldset>
              );
            })}
          </div>
          <button type="button" onClick={() => setReading({ ...reading, parties: [...reading.parties, { name: '', role: '' }] })} className={`mb-2 ${QUIET_CLASS}`} style={QUIET}>
            {ADD_PARTY}
          </button>
          <p id={ids.needed} aria-live="polite" className="mb-5 text-sm">
            {blocked ? PARTY_NEEDED : ''}
          </p>
        </>
      ) : (
        <label className="mb-5 block">
          <span className="mb-1 block font-semibold">{PRODUCT_LABEL}</span>
          <input value={reading.product} onChange={(e) => setReading({ ...reading, product: e.target.value })} className={INPUT} style={BOX} />
        </label>
      )}

      <h3 className="mb-2 font-semibold">{PARTS_LABEL}</h3>
      <ol className="mb-6 grid gap-3">
        {reading.parts.map((part, i) => (
          <li key={i}>
            <label className="block">
              <span className="mb-1 block text-sm" style={{ color: 'var(--muted)' }}>
                {PART_SECTIONS(partRefs(sections, part.sections))}
              </span>
              <input
                value={part.title}
                onChange={(e) => setParts(reading.parts.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                className={INPUT}
                style={BOX}
              />
            </label>
          </li>
        ))}
      </ol>

      {!fixed && (
        <button type="button" onClick={next} aria-describedby={blocked ? ids.needed : undefined} className={PRIMARY_CLASS} style={PRIMARY}>
          {TO_CONTEXT}
        </button>
      )}
    </section>
  );
}
