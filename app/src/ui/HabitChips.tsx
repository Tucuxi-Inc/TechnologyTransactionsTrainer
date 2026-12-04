import { FOCUS } from '@/ui/focus';
import { useArrivals } from '@/ui/useArrivals';
import './motion.css';

interface Chip {
  id: string;
  name: string;
}

/**
 * A row of habit names. Chips are plain, and `quiet` ones are muted. A chip added after the row first rendered pops in.
 * With `onOpen`, each chip is a button named by its habit, and pressing it calls `onOpen` with the habit's id.
 */
export function HabitChips({ chips, label, quiet = false, onOpen }: { chips: Chip[]; label: string; quiet?: boolean; onOpen?: (id: string) => void }) {
  const arrived = useArrivals(chips.map((c) => c.id));
  const style = quiet
    ? { background: 'transparent', border: '1px dashed var(--line)', color: 'var(--muted)' }
    : { background: 'var(--sheet)', border: '1px solid var(--line)', color: 'var(--ink)' };
  const chipClass = 'rounded-full px-3 py-1 text-sm font-semibold';
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5" style={{ fontFamily: 'var(--font-ui)' }}>
      {chips.map((c) =>
        onOpen ? (
          <li key={c.id} className={arrived(c.id) ? 'pop' : undefined}>
            <button type="button" data-chip={c.id} onClick={() => onOpen(c.id)} className={`${chipClass} ${FOCUS}`} style={style}>
              {c.name}
            </button>
          </li>
        ) : (
          <li key={c.id} className={`${chipClass}${arrived(c.id) ? ' pop' : ''}`} style={style}>
            {c.name}
          </li>
        ),
      )}
    </ul>
  );
}
