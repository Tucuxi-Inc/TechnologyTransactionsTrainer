import { COPYRIGHT, TERMS_OF } from '@/ui/copy-batch-10';
import { LegalPage } from './LegalPage';
import { LegalSections } from './LegalText';
import { TERMS, TERMS_TITLE } from './terms';

/** The Terms of use to read: T0 in bold as their first line, then H1 to H11. */
export function TermsPage({ onBack }: { onBack: () => void }) {
  return (
    <LegalPage title={TERMS_TITLE} footer={`${TERMS_OF(TERMS.version)} ${COPYRIGHT}`} onBack={onBack}>
      <TermsText level={3} />
    </LegalPage>
  );
}

/** The terms in full: T0 first, in bold, then every section. */
export function TermsText({ level }: { level: 3 | 4 }) {
  return (
    <>
      <p className="mb-3">
        <strong>{TERMS.notice}</strong>
      </p>
      <LegalSections sections={TERMS.sections} level={level} />
    </>
  );
}
