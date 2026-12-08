import { useEffect, useState } from 'react';
import { isDesktop, openOutside } from '@/platform/desktop';
import { MAPPER_ACK, MAPPER_ACK_LINK, NOTICES_HEADING } from '@/ui/copy-batch-11';
import { OUTSIDE_LINK_FAILED } from '@/ui/copy-batch-9';
import { MAPPER_URL } from '@/ui/explain/Story';
import { FOCUS } from '@/ui/focus';
import { LegalPage } from './LegalPage';
import type { NoticeGroup, ThirdParty } from './third-party';

/**
 * The notices to read (#notices, Settings' Legal and about; M4 Task 8): the acknowledgement of the Public Reasoning Mapper (M135),
 * then the licence of everything the app is made of. It reads and writes nothing and calls nothing: the licences are in the build,
 * in a chunk of their own that loads when this page opens. The acknowledgement describes the method and links it; it says nothing about
 * where these particular habits came from. The crates are the Mac app's, and are shown there only.
 */
export function NoticesPage({ onBack }: { onBack: () => void }) {
  const [notices, setNotices] = useState<ThirdParty | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    import('./third-party')
      .then((m) => live && setNotices(m.THIRD_PARTY))
      .catch((e) => console.warn('Could not load the notices.', e));
    return () => {
      live = false;
    };
  }, []);
  const openMapper = async () => {
    setFailed(false);
    try {
      await openOutside(MAPPER_URL);
    } catch (e) {
      console.warn('Could not open the Mapper.', e);
      setFailed(true);
    }
  };
  const at = MAPPER_ACK.indexOf(MAPPER_ACK_LINK);
  return (
    <LegalPage title={NOTICES_HEADING} onBack={onBack}>
      <p className="mb-3">
        {MAPPER_ACK.slice(0, at)}
        <a
          href={MAPPER_URL}
          target="_blank"
          rel="noopener noreferrer"
          // On the Mac the window opens no new tab, and on the web the page must not be left: both go through openOutside.
          onClick={(e) => {
            e.preventDefault();
            void openMapper();
          }}
          className={`underline ${FOCUS}`}
          style={{ color: 'var(--accent)' }}
        >
          {MAPPER_ACK_LINK}
        </a>
        {MAPPER_ACK.slice(at + MAPPER_ACK_LINK.length)}
      </p>
      <p role="alert" className="mb-3 text-sm">
        {failed ? OUTSIDE_LINK_FAILED : ''}
      </p>
      {notices && <Groups groups={notices.npm} />}
      {notices && <Groups groups={notices.npmVendored} />}
      {notices && isDesktop() && <Groups groups={notices.crates} />}
      {notices && isDesktop() && <Standard {...notices.standardTexts} />}
    </LegalPage>
  );
}

/** The standard licence texts the crates published without a licence file point to, each once, under its licence. */
function Standard({ heading, texts }: ThirdParty['standardTexts']) {
  return (
    <section className="mb-6">
      <h3 className="mb-3 font-semibold">{heading}</h3>
      {texts.map((t) => (
        <section key={t.licence} className="mb-6">
          <h4 className="mb-2 font-semibold">{t.licence}</h4>
          <p className="mb-2">{t.note}</p>
          <pre className="overflow-x-auto whitespace-pre-wrap text-xs" style={{ fontFamily: 'var(--font-ui)' }}>
            {t.text}
          </pre>
        </section>
      ))}
    </section>
  );
}

/** Each licence text once, under the packages it covers. */
function Groups({ groups }: { groups: NoticeGroup[] }) {
  return (
    <>
      {groups.map((g) => (
        <section key={g.packages[0].name + g.packages[0].version} className="mb-6">
          <ul className="mb-2 list-disc pl-6">
            {g.packages.map((p) => (
              <li key={`${p.name}@${p.version}`}>{`${p.name} ${p.version} (${p.licence})`}</li>
            ))}
          </ul>
          <pre className="overflow-x-auto whitespace-pre-wrap text-xs" style={{ fontFamily: 'var(--font-ui)' }}>
            {g.text}
          </pre>
        </section>
      ))}
    </>
  );
}
