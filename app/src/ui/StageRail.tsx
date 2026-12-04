import { useState } from 'react';
import './stage-rail.css';

export type Stage = 'frame' | 'analyse' | 'advise' | 'reflect';

const STAGES: { id: Stage; name: string }[] = [
  { id: 'frame', name: 'Frame' },
  { id: 'analyse', name: 'Analyze' },
  { id: 'advise', name: 'Advise' },
  { id: 'reflect', name: 'Reflect' },
];
const Y = [26, 96, 166, 236];
const X = 26;
const RIVER = 'M26 26 C 52 50, 0 72, 26 96 S 52 142, 26 166 S 0 212, 26 236';
const SEGMENTS = [
  'M26 26 C 52 50, 0 72, 26 96',
  'M26 96 C 52 120, 52 142, 26 166',
  'M26 166 C 0 190, 0 212, 26 236',
];

export function StageRail({ current }: { current: Stage }) {
  const idx = STAGES.findIndex((s) => s.id === current);
  // The stage shown, the one the flow runs from, and which change of stage this is. A change of stage sets `from`
  // (adjusted while rendering, so the first frame of the new stage already flows) and counts one more change: the flow's
  // elements are keyed by that count, so each change is an animation of its own, started from the beginning even when
  // the last one is still running. `from` stays until that change's halo animation ends, so drawing the rail again
  // meanwhile (a save settling, a key typed) does not cut the flow short, and the end of an earlier flow is not heard.
  // Under reduced motion nothing runs, so the marks stay, unmoving, until the next change of stage.
  const [flow, setFlow] = useState({ idx, from: idx, n: 0 });
  if (flow.idx !== idx) setFlow({ idx, from: flow.idx, n: flow.n + 1 });
  const from = flow.idx === idx ? flow.from : flow.idx;
  const n = flow.idx === idx ? flow.n : flow.n + 1;
  const advancing = idx > from;
  const flowed = () => setFlow((f) => (f.n === n ? { ...f, from: f.idx } : f));

  return (
    <div className="rail">
      <svg
        viewBox="0 0 160 262"
        width="100%"
        role="img"
        aria-label={`Stage ${idx + 1} of 4: ${STAGES[idx].name}`}
      >
        <path className="bed" d={RIVER} fill="none" strokeWidth={5} strokeLinecap="round" />
        {SEGMENTS.slice(0, idx).map((d, i) => (
          <path
            key={i === idx - 1 && advancing ? `${i}-${n}` : i}
            className={i === idx - 1 && advancing ? 'flowed seg advancing' : 'flowed seg'}
            pathLength={100}
            d={d}
            fill="none"
            strokeWidth={5}
            strokeLinecap="round"
          />
        ))}
        <circle
          key={`halo-${n}`}
          className={advancing ? 'halo advancing' : 'halo'}
          onAnimationEnd={advancing ? flowed : undefined}
          cx={X}
          cy={Y[idx]}
          r={13}
          style={advancing ? ({ '--from': `${(from - idx) * 70}px` } as React.CSSProperties) : undefined}
        />
        {Y.map((y, i) => (
          <circle
            key={y}
            className={`pool${i < idx ? ' done' : ''}${i === idx ? ' cur' : ''}`}
            cx={X}
            cy={y}
            r={8}
            strokeWidth={2.5}
          />
        ))}
        {STAGES.map((s, i) => (
          <text key={s.id} x={50} y={Y[i] + 5}>
            {s.name}
          </text>
        ))}
      </svg>
    </div>
  );
}
