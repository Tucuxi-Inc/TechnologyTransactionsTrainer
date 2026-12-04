// The explainer's fourth piece (M3 Task 10, PRD §6.8): the six questions and "whether". X15 is drawn as a gate standing in front of
// the six rows, X16 to X21, each named by the word its line begins with. The drawing is hidden from screen readers; beside it, a
// list holds every line, X15 to X22, in reading order, and that list is what a screen reader reads. X33 is the drawing's caption.
import { SIX_CAPTION, SIX_HOW, SIX_THEORY, SIX_WHAT, SIX_WHEN, SIX_WHERE, SIX_WHETHER, SIX_WHO, SIX_WHY } from '@/ui/copy-batch-6';

/**
 * Every text and background pair the diagram draws: the rows' words and the list in --ink on --sheet, the gate's word in --ink on
 * --margin, X33 in --muted on --sheet. tokens.test.ts holds each to 4.5:1 in both themes.
 */
export const SIX_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['--ink', '--sheet'],
  ['--ink', '--margin'],
  ['--muted', '--sheet'],
];

const ROWS = [SIX_WHO, SIX_WHAT, SIX_WHEN, SIX_WHERE, SIX_WHY, SIX_HOW];
/** The text equivalent, in reading order: the gate, the six rows, and X22. */
export const SIX_LINES = [SIX_WHETHER, ...ROWS, SIX_CAPTION];
/** The word a line begins with, before its colon: what the drawing writes. */
const wordOf = (line: string) => line.slice(0, line.indexOf(':'));

// The drawing's geometry (SVG user units): the gate at the left, the six rows to its right, a line from the gate to each.
const ROW_H = 40;
const ROW_GAP = 12;
const TOP = 12;
const GATE = { x: 12, y: TOP, width: 150, height: ROWS.length * (ROW_H + ROW_GAP) - ROW_GAP };
const ROW_X = 250;
const ROW_W = 220;
const W = ROW_X + ROW_W + 12;
const H = GATE.y + GATE.height + TOP;

export function SixQuestions() {
  return (
    <div className="grid items-start gap-6 md:grid-cols-2">
      <figure className="m-0">
        <svg aria-hidden="true" focusable="false" viewBox={`0 0 ${W} ${H}`} className="h-auto w-full max-w-lg" style={{ fontFamily: 'var(--font-ui)' }}>
          <rect data-six-gate="" x={GATE.x} y={GATE.y} width={GATE.width} height={GATE.height} rx={10} fill="var(--margin)" stroke="var(--accent)" strokeWidth={3} />
          <text x={GATE.x + GATE.width / 2} y={GATE.y + GATE.height / 2} textAnchor="middle" dominantBaseline="middle" fontSize={22} fontWeight={700} fill="var(--ink)">
            {wordOf(SIX_WHETHER)}
          </text>
          {ROWS.map((line, i) => {
            const y = TOP + i * (ROW_H + ROW_GAP);
            return (
              <g key={line}>
                <line x1={GATE.x + GATE.width} y1={y + ROW_H / 2} x2={ROW_X} y2={y + ROW_H / 2} stroke="var(--line)" strokeWidth={2} />
                <rect data-six-row="" x={ROW_X} y={y} width={ROW_W} height={ROW_H} rx={8} fill="var(--sheet)" stroke="var(--line)" strokeWidth={2} />
                <text x={ROW_X + 16} y={y + ROW_H / 2} dominantBaseline="middle" fontSize={18} fontWeight={600} fill="var(--ink)">
                  {wordOf(line)}
                </text>
              </g>
            );
          })}
        </svg>
        <figcaption className="mt-2 max-w-prose text-sm" style={{ color: 'var(--muted)' }}>
          {SIX_THEORY}
        </figcaption>
      </figure>
      <ul data-six-text="" className="grid max-w-prose gap-2" style={{ color: 'var(--ink)' }}>
        {SIX_LINES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
