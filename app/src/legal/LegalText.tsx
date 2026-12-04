import { Fragment, type ReactNode } from 'react';
import type { LegalSection } from './terms';

/** Text set in **double asterisks** in the source is shown in bold (the privacy notice's Export, Import and Erase everything). */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  );
}

/** A paragraph of the source: its opening words, and the items of its list where it has one (lines starting "\n- "). */
export function LegalParagraph({ text }: { text: string }) {
  const [lead, ...items] = text.split('\n- ');
  return (
    <>
      <p className="mb-3">{inline(lead)}</p>
      {items.length > 0 && (
        <ul className="mb-3 list-disc pl-6">
          {items.map((item) => (
            <li key={item} className="mb-1">
              {inline(item)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The sections of the terms or of the privacy notice, each heading then its paragraphs, at heading level `level`. The text is
 * drawn in --ink on --sheet only (LEGAL_TEXT_PAIRS).
 */
export function LegalSections({ sections, level }: { sections: LegalSection[]; level: 3 | 4 }) {
  const H = level === 3 ? 'h3' : 'h4';
  return (
    <>
      {sections.map((s) => (
        <section key={s.heading}>
          <H className="mb-2 mt-4 text-lg font-semibold">{s.heading}</H>
          {s.paragraphs.map((p) => (
            <LegalParagraph key={p} text={p} />
          ))}
        </section>
      ))}
    </>
  );
}
