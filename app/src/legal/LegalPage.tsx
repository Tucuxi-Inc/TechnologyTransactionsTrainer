import type { ReactNode } from 'react';
import { COPYRIGHT } from '@/ui/copy-batch-10';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';

/**
 * A page to read the terms or the privacy notice on (#terms, #privacy, Welcome's links, Settings' Legal and about). It reads and
 * writes nothing and asks no provider: the text is in the build. Its colours are LEGAL_TEXT_PAIRS (Agreement.tsx).
 */
export function LegalPage({ title, footer, onBack, children }: { title: string; footer?: string; onBack: () => void; children: ReactNode }) {
  return (
    <section className="mx-auto max-w-2xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-4 text-2xl">{title}</FocusHeading>
      <div className="mb-6">{children}</div>
      <p className="mb-6 text-sm" style={{ color: 'var(--muted)' }}>
        {footer ?? COPYRIGHT}
      </p>
      <button
        type="button"
        onClick={onBack}
        className={`rounded px-4 py-2 ${FOCUS}`}
        style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
      >
        Back
      </button>
    </section>
  );
}
