import { LegalPage } from './LegalPage';
import { LegalSections } from './LegalText';
import { PRIVACY } from './privacy';
import { PRIVACY_TITLE } from './terms';

/** The Privacy notice to read: H12 to H19. */
export function PrivacyPage({ onBack }: { onBack: () => void }) {
  return (
    <LegalPage title={PRIVACY_TITLE} onBack={onBack}>
      <LegalSections sections={PRIVACY.sections} level={3} />
    </LegalPage>
  );
}
