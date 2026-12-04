import type { Help } from '@/engine/session';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]';

const BUTTONS: { label: string; help: Help | 'show' }[] = [
  { label: 'Nudge me', help: 'nudge' },
  { label: 'Make it smaller', help: 'smaller' },
  { label: 'Show me', help: 'show' },
];

export function HelpButtons({ onHelp, disabled }: { onHelp: (h: Help | 'show') => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2" style={{ fontFamily: 'var(--font-ui)' }}>
      {BUTTONS.map((b) => (
        <button
          key={b.help}
          type="button"
          disabled={disabled}
          onClick={() => onHelp(b.help)}
          className={`rounded px-3 py-1 disabled:opacity-50 ${FOCUS}`}
          style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
        >
          {b.label}
        </button>
      ))}
    </div>
  );
}
