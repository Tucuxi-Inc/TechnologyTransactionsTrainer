// The 3D graph's colours (M3 Task 18), from the app's tokens, with no `three`: Graph3D.ts paints with them, and tokens.test.ts holds
// each graphic colour to 3:1 against the canvas's background (--sheet) in both themes (WCAG 1.4.11, non-text contrast). His look, in the
// app's tokens: the expert tiers in --accent, the universal tiers in --ink, deal knowledge in --muted, the live layer in --lantern.
// A colour that a mix would leave under 3:1 is pulled toward --ink until it reaches it, so a token change cannot fade a tier into
// the sheet.
import type { GraphTier } from './graph-data';

export type Palette = Record<'--sheet' | '--margin' | '--line' | '--ink' | '--muted' | '--accent' | '--lantern', string>;
export const PALETTE_TOKENS: (keyof Palette)[] = ['--sheet', '--margin', '--line', '--ink', '--muted', '--accent', '--lantern'];

/** The least contrast a graphic colour has against the canvas. */
export const NON_TEXT_MIN = 3;

const rgb = (hex: string): [number, number, number] => {
  const h = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? '808080';
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const hexOf = (c: number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
/** `a` mixed `percent` % over `b`, as CSS's color-mix in sRGB. */
export const mix = (a: string, percent: number, b: string): string => {
  const [x, y] = [rgb(a), rgb(b)];
  return hexOf(x.map((v, i) => y[i] + ((v - y[i]) * percent) / 100));
};
const luminance = (hex: string) => {
  const c = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** `colour`, or the least mix of it toward `ink` that stands 3:1 against `bg`. */
export function standing(colour: string, bg: string, ink: string): string {
  for (let p = 0; p <= 100; p += 2) {
    const c = mix(ink, p, colour);
    if (contrast(c, bg) >= NON_TEXT_MIN) return c;
  }
  return ink;
}

export interface GraphColours {
  bg: string;
  tier: Record<GraphTier, string>;
  link: string;
  /** The active habit, its live links and particles. */
  lit: string;
  /** A habit already worked. */
  history: string;
  ink: string;
  muted: string;
  accent: string;
  /** Progress look: a habit not met yet (its ring, dashed, carries the state). */
  plain: string;
  /** Progress look: the lantern fill, from Met (its ring carries the state). */
  lantern: string;
  topic: string;
}

/** The graph's colours for a theme's tokens. */
export function graphColours(p: Palette): GraphColours {
  const s = p['--sheet'];
  const ink = p['--ink'];
  const stand = (c: string) => standing(c, s, ink);
  return {
    bg: s,
    tier: {
      e3: stand(p['--accent']), e2: stand(mix(p['--accent'], 78, s)), e1: stand(mix(p['--accent'], 58, s)),
      u3: stand(mix(ink, 70, s)), u2: stand(mix(ink, 52, s)), u1: stand(mix(ink, 36, s)),
      t: stand(mix(p['--muted'], 45, s)),
    },
    link: stand(p['--muted']),
    lit: stand(p['--lantern']),
    history: stand(mix(p['--lantern'], 50, p['--muted'])),
    ink,
    muted: p['--muted'],
    accent: p['--accent'],
    plain: mix(p['--muted'], 25, s),
    lantern: mix(p['--lantern'], 35, s),
    topic: stand(mix(p['--muted'], 45, s)),
  };
}

/** Every graphic colour held to 3:1 against the canvas: the tiers and the live layer (links, active, history). */
export function graphicColours(c: GraphColours): Record<string, string> {
  return { ...Object.fromEntries(Object.entries(c.tier).map(([k, v]) => [`tier ${k}`, v])), link: c.link, lit: c.lit, history: c.history, topic: c.topic };
}
