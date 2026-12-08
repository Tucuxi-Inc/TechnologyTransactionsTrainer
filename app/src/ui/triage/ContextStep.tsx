import { useId, useState } from 'react';
import { CONTEXT_POLES, type Context } from '@/content/context-poles';
import { CONTEXT_SAYS } from '@/engine/context';
import { contextNeeded } from '@/engine/triage/product';
import { productLens, SECTORS, SETTING_TEXT_MAX, type DealContext, type ProductContext, type ProductField, type Triage } from '@/engine/triage/types';
import {
  AUDIENCE_OPTIONS, CONTEXT_HEADING_DRAFT, CONTEXT_HEADING_PRODUCT, CONTEXT_NEEDED, DEAL_QUESTIONS, DOC_DOESNT_SAY, FROM_DOC_LABEL, PRODUCT_QUESTIONS,
  SECTOR_NAMES, SIDE_OPTIONS, STAGE_OPTIONS, TO_SWEEP,
} from '@/ui/copy-batch-13';
import { CONTEXT_BACK, SIDE_NEEDED } from '@/ui/copy-batch-14';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { PRIMARY, PRIMARY_CLASS } from '@/ui/session/parts';
import { productContextFrom } from './newTriage';
import type { StepProps } from './TriageScreen';

const BOX = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };
const INPUT = `w-full rounded p-2 ${FOCUS}`;
const FIELDS: readonly ProductField[] = ['does', 'dataFlow', 'users', 'aim'];

/** One choice of a closed list, as radios under a question: the question names the group. */
function Choice<K extends string>({ question, options, value, onChange }: { question: string; options: Readonly<Record<K, string>>; value: K | null | undefined; onChange: (k: K) => void }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id} className="mb-5">
      <p id={id} className="mb-1 font-semibold">
        {question}
      </p>
      <div className="grid gap-1">
        {(Object.keys(options) as K[]).map((k) => (
          <label key={k} className="flex items-start gap-2">
            <input type="radio" name={id} checked={value === k} onChange={() => onChange(k)} className={`mt-1 ${FOCUS}`} />
            <span>{options[k]}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** A line of free text under its question. */
function Text({ question, value, onChange, max }: { question: string; value: string; onChange: (v: string) => void; max?: number }) {
  return (
    <label className="mb-5 block">
      <span className="mb-1 block font-semibold">{question}</span>
      <input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className={INPUT} style={BOX} />
    </label>
  );
}

/** The way on: to the sweep at the context step, or back to the step the learner was on when the rail opened the context again. */
function GoOn({ back, onClick, describedBy }: { back?: () => void; onClick: () => void; describedBy?: string }) {
  return (
    <button type="button" onClick={onClick} aria-describedby={describedBy} className={PRIMARY_CLASS} style={PRIMARY}>
      {back ? CONTEXT_BACK : TO_SWEEP}
    </button>
  );
}

/**
 * A product's starting context: as kept, or blank for a typed question; each product question the document answers and the learner has
 * left blank starts from the document's own words (`fromDoc`), for the learner to keep, edit or replace.
 */
function productStart(t: Triage): ProductContext {
  const base = t.context !== null && 'audience' in t.context ? t.context : productContextFrom({});
  const out = { ...base };
  for (const f of FIELDS) {
    const q = base.fromDoc[f];
    if (out[f].trim() === '' && q !== undefined) out[f] = q.text;
  }
  return out;
}

/** One product question: its box, and beside it the document's own words, or for a document that does not answer it, that mark. */
function ProductField({ field, c, document, onChange }: { field: ProductField; c: ProductContext; document: boolean; onChange: (v: string) => void }) {
  const ids = { q: useId(), box: useId(), note: useId() };
  const quote = c.fromDoc[field];
  return (
    <div role="group" aria-labelledby={ids.q} className="mb-5">
      <label id={ids.q} htmlFor={ids.box} className="mb-1 block font-semibold">
        {PRODUCT_QUESTIONS[field]}
      </label>
      {quote !== undefined ? (
        <p id={ids.note} className="mb-1 text-sm" style={{ color: 'var(--muted)' }}>
          <span>{FROM_DOC_LABEL}</span> <q>{quote.text}</q>
        </p>
      ) : (
        document && (
          <p id={ids.note} className="mb-1 text-sm" style={{ color: 'var(--muted)' }}>
            {DOC_DOESNT_SAY}
          </p>
        )
      )}
      <textarea
        id={ids.box}
        rows={2}
        value={c[field]}
        aria-describedby={quote !== undefined || document ? ids.note : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT}
        style={BOX}
      />
    </div>
  );
}

function ProductForm({ triage, update, back }: Pick<StepProps, 'triage' | 'update' | 'back'>) {
  const [c, setC] = useState<ProductContext>(() => productStart(triage));
  const neededId = useId();
  const document = triage.kind === 'product';
  const needed = contextNeeded(c);
  const set = (next: ProductContext) => {
    setC(next);
    update((t) => ({ ...t, context: next, updatedAt: Date.now() })).catch((e: unknown) => console.warn('Could not save the context.', e));
  };
  const goOn = () => {
    if (needed.length > 0) return;
    update((t) => ({ ...t, context: c, step: back ? t.step : 'sweep', updatedAt: Date.now() })).then(
      () => back?.(),
      (e: unknown) => console.warn('Could not save the context.', e),
    );
  };
  return (
    <section style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-5 text-2xl">{CONTEXT_HEADING_PRODUCT}</FocusHeading>
      {FIELDS.map((f) => (
        <ProductField key={f} field={f} c={c} document={document} onChange={(v) => set({ ...c, [f]: v })} />
      ))}
      <Choice question={PRODUCT_QUESTIONS.stage} options={STAGE_OPTIONS} value={c.stage} onChange={(stage) => set({ ...c, stage })} />
      <Choice question={PRODUCT_QUESTIONS.audience} options={AUDIENCE_OPTIONS} value={c.audience} onChange={(audience) => set({ ...c, audience })} />
      <Choice
        question={PRODUCT_QUESTIONS.sector}
        options={Object.fromEntries(SECTORS.map((s) => [s, SECTOR_NAMES[s]])) as Record<(typeof SECTORS)[number], string>}
        value={c.sector}
        onChange={(sector) => set({ ...c, sector })}
      />
      <Text question={PRODUCT_QUESTIONS.sectorNote} value={c.sectorNote} max={SETTING_TEXT_MAX} onChange={(sectorNote) => set({ ...c, sectorNote })} />
      <Text question={PRODUCT_QUESTIONS.regions} value={c.regions} max={SETTING_TEXT_MAX} onChange={(regions) => set({ ...c, regions })} />
      <ul id={neededId} aria-live="polite" className="mb-4 text-sm">
        {needed.map((n) => (
          <li key={n}>{CONTEXT_NEEDED[n]}</li>
        ))}
      </ul>
      <GoOn back={back} onClick={goOn} describedBy={needed.length > 0 ? neededId : undefined} />
    </section>
  );
}

/** A pole's choices for a deal question: each pole of the dimension, said as the plain circumstance it is (`CONTEXT_SAYS`). */
const polesOf = <D extends keyof Context>(d: D) =>
  Object.fromEntries(CONTEXT_POLES[d].map((p) => [p, (CONTEXT_SAYS[d] as Record<string, string>)[p]])) as Record<Context[D], string>;

/**
 * The deal questions that are poles of the situation, by the dimension each is kept under (Task 8's ruling: leverage is leverage, what
 * is at stake is stakes, how hard it is to walk away is reversibility; and how long the relationship runs is the relationship).
 */
const DEAL_POLES = [
  ['leverage', 'leverage'],
  ['stakes', 'stakes'],
  ['term', 'relationship'],
  ['walkAway', 'reversibility'],
] as const satisfies readonly (readonly [keyof typeof DEAL_QUESTIONS, keyof Context])[];

type DealDraft = Omit<DealContext, 'side'> & { side: DealContext['side'] | null };

function DealForm({ triage, update, back }: Pick<StepProps, 'triage' | 'update' | 'back'>) {
  const [c, setC] = useState<DealDraft>(() =>
    triage.context !== null && 'side' in triage.context ? triage.context : { side: null, sideNote: '', needs: '', value: '', poles: {} },
  );
  const sideId = useId();
  const kept = (d: DealDraft): DealContext | null => (d.side === null ? null : { ...d, side: d.side });
  const set = (next: DealDraft) => {
    setC(next);
    const k = kept(next);
    // A deal's context is kept once its side is chosen: a context with no side is not one.
    if (k) update((t) => ({ ...t, context: k, updatedAt: Date.now() })).catch((e: unknown) => console.warn('Could not save the context.', e));
  };
  const goOn = () => {
    const k = kept(c);
    if (!k) return;
    update((t) => ({ ...t, context: k, step: back ? t.step : 'sweep', updatedAt: Date.now() })).then(
      () => back?.(),
      (e: unknown) => console.warn('Could not save the context.', e),
    );
  };
  const question = (key: (typeof DEAL_POLES)[number][0], d: (typeof DEAL_POLES)[number][1]) => (
    <Choice
      key={key}
      question={DEAL_QUESTIONS[key]}
      options={polesOf(d) as Record<string, string>}
      value={c.poles[d] as string | undefined}
      onChange={(pole) => set({ ...c, poles: { ...c.poles, [d]: pole } })}
    />
  );
  return (
    <section style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-5 text-2xl">{CONTEXT_HEADING_DRAFT}</FocusHeading>
      <Choice question={DEAL_QUESTIONS.side} options={SIDE_OPTIONS} value={c.side} onChange={(side) => set({ ...c, side })} />
      <Text question={DEAL_QUESTIONS.sideNote} value={c.sideNote} onChange={(sideNote) => set({ ...c, sideNote })} />
      {question('leverage', 'leverage')}
      <Text question={DEAL_QUESTIONS.needs} value={c.needs} onChange={(needs) => set({ ...c, needs })} />
      <Text question={DEAL_QUESTIONS.value} value={c.value} onChange={(value) => set({ ...c, value })} />
      {DEAL_POLES.filter(([key]) => key !== 'leverage').map(([key, d]) => question(key, d))}
      <p id={sideId} aria-live="polite" className="mb-4 text-sm">
        {c.side === null ? SIDE_NEEDED : ''}
      </p>
      <GoOn back={back} onClick={goOn} describedBy={c.side === null ? sideId : undefined} />
    </section>
  );
}

/**
 * Context before clauses (spec §6.3, §6.10). A product document or a question: what the product does, how data moves, who uses it and
 * what the team is after (each starting from the document's own words where it gives them, shown beside the box, or marked "The
 * document doesn't say"), how far along it is, and the setting: who it is sold to, its sector, and optionally a note on the sector and
 * where it launches. The sweep waits until `contextNeeded` finds nothing missing. A draft agreement: the learner's side, leverage, what
 * the business needs, what the deal is worth and what is at stake, how long it runs and how hard it is to walk away, each fact of the
 * situation chosen as the plain sentence it is. The sweep waits on the side. Saved as the learner goes; opened again from the rail
 * (`back`), the way on goes back to the step the learner was on and the step is not changed.
 */
export function ContextStep({ triage, update, back }: StepProps) {
  return productLens(triage) ? <ProductForm triage={triage} update={update} back={back} /> : <DealForm triage={triage} update={update} back={back} />;
}
