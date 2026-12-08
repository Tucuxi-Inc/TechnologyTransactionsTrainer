import type { TriageStep } from '@/engine/triage/types';
import { CHANGE_CONTEXT, STEP_NAMES, STEPS_LABEL } from '@/ui/copy-batch-13';
import { QUIET, QUIET_CLASS } from '@/ui/session/parts';

const STEPS = ['read', 'context', 'sweep', 'sort', 'depth', 'reflect'] as const;

/**
 * The triage's steps in order, the current one marked (`aria-current="step"`), those before it shown as done. A finished triage
 * ('done') shows every step done. No motion. From the sweep on, the screen gives `onChangeContext`, and the rail offers to change the
 * context (M189): the mentor follows the context as it stands at each call.
 */
export function TriageRail({ step, onChangeContext }: { step: TriageStep; onChangeContext?: () => void }) {
  const at = step === 'done' ? STEPS.length : STEPS.indexOf(step);
  return (
    <div role="group" aria-label={STEPS_LABEL} className="mb-6 flex flex-wrap items-center gap-3" style={{ fontFamily: 'var(--font-ui)' }}>
      <ol className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={i === at ? 'step' : undefined}
            className="rounded px-2 py-1"
            style={{
              border: `1.5px solid ${i === at ? 'var(--accent)' : 'var(--line)'}`,
              color: i <= at ? 'var(--ink)' : 'var(--muted)',
              fontWeight: i === at ? 600 : 400,
            }}
          >
            {STEP_NAMES[s]}
          </li>
        ))}
      </ol>
      {onChangeContext && (
        <button type="button" onClick={onChangeContext} className={`text-sm ${QUIET_CLASS}`} style={QUIET}>
          {CHANGE_CONTEXT}
        </button>
      )}
    </div>
  );
}
