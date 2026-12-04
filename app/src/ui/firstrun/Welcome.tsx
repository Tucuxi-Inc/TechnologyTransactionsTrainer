import { PRIVACY_TITLE, TERMS_TITLE } from '@/legal/terms';
import { FocusHeading } from '@/ui/FocusHeading';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]';

/**
 * The first screen after the agreement (M4 Task 7). Start writes nothing: the agreement is stored by the agreement screen, in front of
 * this one, and Welcome no longer says "By starting you accept" (it would not be true). Its two links open the texts to read again.
 */
export function Welcome({
  onStart,
  onExplain,
  onLegal,
}: {
  onStart: () => void;
  onExplain: () => void;
  onLegal: (doc: 'terms' | 'privacy') => void;
}) {
  const link = (doc: 'terms' | 'privacy', label: string) => (
    <a
      href={`#${doc}`}
      onClick={(e) => {
        e.preventDefault();
        onLegal(doc);
      }}
      className={`underline ${FOCUS}`}
      style={{ color: 'var(--accent)' }}
    >
      {label}
    </a>
  );

  return (
    <section className="mx-auto max-w-xl px-4 py-12 text-center" style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-3 text-3xl">Practice thinking through a deal, with a mentor beside you.</FocusHeading>
      <p className="mb-6" style={{ color: 'var(--muted)' }}>
        Short scenarios from product counseling and technology transactions. The mentor asks, nudges, and shows you how
        an experienced counsel would approach each one.
      </p>
      <div className="mb-4">
        <button
          type="button"
          onClick={onStart}
          className={`rounded px-5 py-2 font-semibold ${FOCUS}`}
          style={{ background: 'var(--accent)', color: 'var(--sheet)' }}
        >
          Start
        </button>
      </div>
      <p className="mb-6">
        <a
          href="#explain"
          onClick={(e) => {
            e.preventDefault();
            onExplain();
          }}
          className={`underline ${FOCUS}`}
          style={{ color: 'var(--accent)' }}
        >
          See how the mentor was built
        </a>
      </p>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Free for personal use. Nothing is collected. What you write goes only to the AI provider you choose.
      </p>
      <p className="flex justify-center gap-4 text-sm">
        {link('terms', TERMS_TITLE)}
        {link('privacy', PRIVACY_TITLE)}
      </p>
    </section>
  );
}
