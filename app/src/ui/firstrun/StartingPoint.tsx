import type { Store, StartingPoint as Point } from '@/store/db';
import { LEVEL_FOR } from '@/engine/sample';
import { FocusHeading } from '@/ui/FocusHeading';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]';

const CHOICES: { id: Point; title: string; line: string }[] = [
  { id: 'student', title: 'Law student', line: 'Contracts class, not much practice yet' },
  { id: 'new_lawyer', title: 'New lawyer', line: 'First couple of years' },
  { id: 'practising', title: 'Practicing, new to tech deals', line: 'Experienced elsewhere' },
  { id: 'not_lawyer', title: 'Not a lawyer', line: 'Curious how counsel think' },
];

/** What the app may say of adjusting the level: the mechanism, and nothing about its being accurate (PRD §6.5, §14). */
export const MECHANISM_LINE = 'How much help you get changes with how your sessions go.';

export function StartingPoint({ store, onDone }: { store: Store; onDone: () => void }) {
  const choose = async (id: Point) => {
    try {
      await store.saveSettings({ startingPoint: id, level: LEVEL_FOR[id] });
    } catch (e) {
      console.warn('Could not save your starting point; carrying on.', e);
    }
    onDone();
  };

  return (
    <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-4 text-2xl">Where are you starting from?</FocusHeading>
      <div className="grid gap-3 sm:grid-cols-2">
        {CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => choose(c.id)}
            className={`rounded p-3 text-left ${FOCUS}`}
            style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
          >
            <span className="block font-semibold">{c.title}</span>
            <span className="block text-sm" style={{ color: 'var(--muted)' }}>
              {c.line}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
        There's no test. This sets how much help you get to start with.
      </p>
      <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
        {MECHANISM_LINE}
      </p>
    </section>
  );
}
