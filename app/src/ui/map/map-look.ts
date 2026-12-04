// How a place on the habit map looks, shared by the flat drawing (HabitMap.tsx) and the 3D drawing (Graph3D.ts), so the two can never
// draw a state differently: each state's outline, the one use of the lantern colour, the band labels and how a name is shortened.
import { NODE_W, type Row } from '@/content/map-layout';
import type { HabitState } from '@/engine/progress';
import { NOT_MET_YET, TIER_1, TIER_2, TIER_3, TOPIC_BAND } from '@/ui/copy-batch-5';
import { STATE_NAME } from '@/ui/state-names';

/** A habit's state as the map shows it: its record's, or `none` (M18) when it has none. */
export type Shown = HabitState | 'none';
export const stateLabel = (s: Shown) => (s === 'none' ? NOT_MET_YET : STATE_NAME[s]);

/** A background, as tokens.test.ts reads it: a token, or a token mixed over another in sRGB. */
export type Bg = string | { mix: string; percent: number; over: string };
export const cssOf = (bg: Bg) => (typeof bg === 'string' ? `var(${bg})` : `color-mix(in srgb, var(${bg.mix}) ${bg.percent}%, var(${bg.over}))`);
/** A habit met or beyond: the only place the lantern colour is used on the map. */
export const LANTERN_FILL: Bg = { mix: '--lantern', percent: 35, over: '--sheet' };
export const met = (s: Shown | null): s is HabitState => s !== null && s !== 'none';

/** Each state's outline, drawn differently, so a state is never told by colour alone: dashed, thin, thicker, thick, double. */
export const OUTLINE: Record<Shown, { width: number; dash?: string; double?: true }> = {
  none: { width: 1.25, dash: '4 3' },
  met: { width: 1.25 },
  practised: { width: 2 },
  repeated: { width: 3 },
  taught_back: { width: 3, double: true },
};

export const ROW_LABEL: Record<Row, string> = { e3: TIER_3, e2: TIER_2, e1: TIER_1, u3: TIER_3, u2: TIER_2, u1: TIER_1, t: TOPIC_BAND };

/** A name in at most `lines` lines of `max` characters, broken at spaces; what does not fit ends in an ellipsis. */
export function wrap(text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= max) line = next;
    else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length <= lines && out.every((l) => l.length <= max)) return out;
  const kept = out.slice(0, lines);
  const last = kept[lines - 1] ?? '';
  kept[kept.length - 1] = `${last.slice(0, max - 1).trimEnd()}…`;
  return kept.map((l) => (l.length > max ? `${l.slice(0, max - 1)}…` : l));
}

/**
 * Text sizes in the drawing's units. At 1280 px the drawing is about 1118 px wide for 1200 units (a scale of 0.93), so 16 units is
 * about 14.9 CSS px and 15.5 about 14.4: no text on the map draws below 14 px there (the design session's ruling). Never shrink
 * these to make a name fit; a name that does not fit is shortened on the place, and whole in the caption, its accessible name and the list.
 */
export const NAME_SIZE = 16;
export const STATE_SIZE = 15.5;
export const LABEL_SIZE = 15.5;
/** Characters of a name that fit on one line of a node at NAME_SIZE (Figtree runs at a little over half an em a character). */
export const NAME_CHARS = Math.floor((NODE_W - 16) / (NAME_SIZE * 0.55));
/** A topic's lines are narrower by its square mark. */
export const TOPIC_CHARS = Math.floor((NODE_W - 34) / (NAME_SIZE * 0.55));
