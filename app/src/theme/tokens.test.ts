import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyTheme } from './theme';

const css = readFileSync(resolve(process.cwd(), 'src/theme/tokens.css'), 'utf8');

type Tokens = Record<string, string>;

function parse(): Record<'dawn' | 'lamplight', Tokens> {
  const out: Record<string, Tokens> = {};
  for (const m of css.matchAll(/\[data-theme='(\w+)'\]\s*\{([^}]*)\}/g)) {
    const t: Tokens = {};
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*;/g)) t[d[1]] = d[2].toUpperCase();
    out[m[1]] = t;
  }
  return out as Record<'dawn' | 'lamplight', Tokens>;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const tokens = parse();
const NAMES = ['--sheet', '--margin', '--line', '--ink', '--muted', '--accent', '--bubble', '--lantern', '--nudge'];

test('token values match the spec', () => {
  expect(tokens.dawn).toEqual({
    '--sheet': '#FBFDFC', '--margin': '#F1F7F5', '--line': '#C5D8D2', '--ink': '#12323A', '--muted': '#55707A',
    '--accent': '#1F5F63', '--bubble': '#D8E8E3', '--lantern': '#F0B24A', '--nudge': '#C8604F',
  });
  expect(tokens.lamplight).toEqual({
    '--sheet': '#0B1D25', '--margin': '#07151C', '--line': '#1F3D49', '--ink': '#EAF3F1', '--muted': '#93ACAF',
    '--accent': '#62D2C5', '--bubble': '#17343F', '--lantern': '#F2A85B', '--nudge': '#E58C7B',
  });
});

test.each(['dawn', 'lamplight'] as const)('%s defines every token', (t) => {
  expect(Object.keys(tokens[t]).sort()).toEqual([...NAMES].sort());
});

/** A background: a token, or a token mixed over another in sRGB, as `color-mix(in srgb, a p%, b)`. */
type Bg = string | { mix: string; percent: number; over: string };

/**
 * Every text colour on every background the app uses, read from the components:
 * - --ink: body text on --sheet; the header, the session margin, the problem line and the
 *   not-saved notice on --margin; learner bubbles and coach marks on --bubble; What you got right
 *   on --lantern mixed 22% into --sheet; marked phrases in the
 *   learner's answer on --accent mixed 14% into --sheet (MarkedAnswer); stage-rail names on --sheet and --margin.
 * - --muted: secondary lines on --sheet (Home, setup, Welcome, the sample, counters, quiet chips,
 *   the mentor's nudge and smaller-question tags, the unavailable cards); margin headings and
 *   "Nothing found" on --margin.
 * - --accent: quiet buttons, links and question-word tags on --sheet; header buttons on --margin;
 *   the "This answer" tag on the marked rung, on --bubble.
 * - --sheet: primary buttons, on --accent.
 * The screens of a written scenario and of the learner's own (the waiting screen, the drafting line and its two
 * states, the paste screen, the reading and the planning wait, the own Frame's chips and boxes, the audience choice, the own Reflect, Home's own-scenario rows and Delete confirmation, and
 * their alert and status lines) draw no pair beyond these: --ink and --muted on --sheet and --margin, --accent on
 * --sheet and --margin, --sheet on --accent, and in the read card --ink and --accent on --bubble and --ink on the
 * --lantern mix. The end-to-end spec "contrast: …" (e2e/dynamic.spec.ts) reads every pair the browser draws on those
 * screens, in both themes, and fails on one that is not listed here.
 * On the rest of M2's screens, e2e/settings.spec.ts read no pair beyond these either, in both themes: Settings (each section,
 * Test's line, the export link, Import's refusal and confirm step, Erase's confirm step), the call estimate on the provider
 * screen, Home's raised line and offer of less help, a written session's Analyze margin with the later question's reply, point
 * 1's read card, the could-not-assess and struggling lines (--ink on --margin, their buttons --accent on --sheet), a
 * non-lawyer's plain words (--ink and its source line --muted, on --margin) and a term's meaning (--ink on --sheet).
 * What both sweeps (e2e/helpers.ts textPairs) read: each element's own text nodes, as drawn, with the colour the browser
 * computes and the background layered under it. What they skip: text typed into an input or a text box (its value is not a
 * text node), ::before and ::after content, text under any ancestor with opacity below 1 or inside a disabled control, hidden
 * text, the stage rail's SVG labels, and every screen neither spec walks (the look-alike's screens among them).
 * Disabled controls (opacity 50-60%) are inactive components, which WCAG 1.4.3 exempts.
 */
const TEXT_PAIRS: [fg: string, bg: Bg][] = [
  ['--ink', '--sheet'],
  ['--ink', '--margin'],
  ['--ink', '--bubble'],
  ['--ink', { mix: '--lantern', percent: 22, over: '--sheet' }],
  ['--ink', { mix: '--accent', percent: 14, over: '--sheet' }],
  ['--muted', '--sheet'],
  ['--muted', '--margin'],
  ['--accent', '--sheet'],
  ['--accent', '--margin'],
  ['--accent', '--bubble'],
  ['--sheet', '--accent'],
  // The habit map (src/ui/map/HabitMap.tsx). A habit met or beyond is filled with --lantern mixed 35% into --sheet, in the
  // drawing and on its list button's state, with its name and state in --ink. Its other text draws no new pair: a habit not
  // met yet and its state in --ink on --sheet, a topic node's name in --ink on --margin, the band labels, the hint and the
  // not-met state in the list in --muted on --sheet, the filter in --ink on --sheet, the view switch --accent on --sheet and,
  // pressed, --sheet on --accent. The stage rail's SVG labels aside, the e2e sweeps do not walk the map yet: these are read
  // from the component, and the one new pair is listed here, so both themes are held to 4.5:1.
  ['--ink', { mix: '--lantern', percent: 35, over: '--sheet' }],
];

/** The pairs the habit map draws, each of which must be one of TEXT_PAIRS above (src/ui/map/HabitMap.tsx exports what it uses). */
test('every text pair the habit map draws is a checked pair', async () => {
  const { MAP_TEXT_PAIRS } = await import('@/ui/map/HabitMap');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  expect(MAP_TEXT_PAIRS.length).toBeGreaterThan(0);
  expect(MAP_TEXT_PAIRS.map(key).filter((k) => !checked.has(k))).toEqual([]);
});

/**
 * The pairs the 3D view draws (src/ui/map/Map3D.tsx exports them, Task 18): the active habit's name and the hover name in --ink on
 * the canvas's --sheet, the controls under it (M80, M100, and the looks M98 and M99, pressed --sheet on --accent) and the hint (M82).
 * M81 is the canvas's name, read and never drawn. Each is a checked pair.
 */
test('every text pair the 3D view draws is a checked pair, M80, M82 and M98 to M100 among them', async () => {
  const { MAP3D_TEXT_PAIRS, MAP3D_COPY_PAIRS } = await import('@/ui/map/Map3D');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  expect(MAP3D_TEXT_PAIRS.length).toBeGreaterThan(0);
  expect(MAP3D_TEXT_PAIRS.map(key).filter((k) => !checked.has(k))).toEqual([]);
  expect(Object.keys(MAP3D_COPY_PAIRS).sort()).toEqual(['M100', 'M80', 'M82', 'M98', 'M99']);
  for (const pairs of Object.values(MAP3D_COPY_PAIRS)) for (const pair of pairs) expect(checked.has(key(pair))).toBe(true);
});

/** The live layer's lines (Task 18): M90 to M92 in the live view, M93 to M97 on the replay, M98 to M100 under the 3D canvas. */
test('every line of M90 to M100 is drawn in a checked pair', async () => {
  const { MAP3D_COPY_PAIRS } = await import('@/ui/map/Map3D');
  const { LIVE_COPY_PAIRS } = await import('@/ui/map/LiveView');
  const { REPLAY_STEP_COPY_PAIRS } = await import('@/ui/map/Replay');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  const all: Record<string, [string, Bg][]> = { ...LIVE_COPY_PAIRS, ...REPLAY_STEP_COPY_PAIRS, M98: MAP3D_COPY_PAIRS.M98, M99: MAP3D_COPY_PAIRS.M99, M100: MAP3D_COPY_PAIRS.M100 };
  expect(Object.keys(all).sort()).toEqual(Array.from({ length: 11 }, (_, i) => `M${90 + i}`).sort());
  for (const [n, pairs] of Object.entries(all)) {
    expect(pairs.length, n).toBeGreaterThan(0);
    for (const pair of pairs) expect(checked.has(key(pair)), `${n}: ${key(pair)}`).toBe(true);
  }
});

/**
 * The pairs the teach-back screen draws (src/ui/teachback/TeachBack.tsx exports them): its text and the first-year's in --ink on
 * --sheet, the counter, the speaker and the standing line in --muted on --sheet, the learner's texts on --bubble, the could-not-assess
 * line on --margin, quiet buttons in --accent and the Send buttons in --sheet on --accent. Each is a checked pair: it adds none.
 */
test('every text pair the teach-back screen draws is a checked pair', async () => {
  const { TEACHBACK_TEXT_PAIRS } = await import('@/ui/teachback/TeachBack');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  expect(TEACHBACK_TEXT_PAIRS.length).toBeGreaterThan(0);
  expect(TEACHBACK_TEXT_PAIRS.map(key).filter((k) => !checked.has(k))).toEqual([]);
});

/**
 * The pairs the teach-back rows of a habit's panel (src/ui/map/NodePanel.tsx) and the sample's provider hint (SampleSession.tsx)
 * draw: --ink and --muted on --sheet, each a checked pair; the tests hold both themes to 4.5:1 on every checked pair.
 */
test('every text pair the teach-back rows and the sample hint draw is a checked pair', async () => {
  const { TEACH_ROW_TEXT_PAIRS } = await import('@/ui/map/NodePanel');
  const { SAMPLE_HINT_TEXT_PAIRS } = await import('@/ui/firstrun/SampleSession');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  for (const pairs of [TEACH_ROW_TEXT_PAIRS, SAMPLE_HINT_TEXT_PAIRS]) {
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs.map(key).filter((k) => !checked.has(k))).toEqual([]);
  }
  // The pairs are held to 4.5:1 in both themes.
  for (const t of ['dawn', 'lamplight'] as const) {
    for (const [fg, bg] of [...TEACH_ROW_TEXT_PAIRS, ...SAMPLE_HINT_TEXT_PAIRS] as [string, string][]) {
      expect(contrast(tokens[t][fg], tokens[t][bg]), `${t} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

/** The pairs the replay draws around its map (src/ui/map/Replay.tsx exports them; the map's own are MAP_TEXT_PAIRS). It adds none. */
test('every text pair the replay draws is a checked pair', async () => {
  const { REPLAY_TEXT_PAIRS } = await import('@/ui/map/Replay');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  expect(REPLAY_TEXT_PAIRS.length).toBeGreaterThan(0);
  expect(REPLAY_TEXT_PAIRS.map(key).filter((k) => !checked.has(k))).toEqual([]);
});

/**
 * The pairs the explainer's story and its six-questions diagram draw (src/ui/explain/Story.tsx and SixQuestions.tsx export them):
 * the story's steps and the diagram's words in --ink on --sheet, the gate's word in --ink on --margin, step names and the Mapper link
 * in --accent on --sheet, a step's number in --sheet on --accent, X12 and X33 in --muted on --sheet. Each is a checked pair.
 */
test('every text pair the story and the six-questions diagram draw is a checked pair', async () => {
  const { STORY_TEXT_PAIRS } = await import('@/ui/explain/Story');
  const { SIX_TEXT_PAIRS } = await import('@/ui/explain/SixQuestions');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  expect(STORY_TEXT_PAIRS.length).toBeGreaterThan(0);
  expect(SIX_TEXT_PAIRS.length).toBeGreaterThan(0);
  expect([...STORY_TEXT_PAIRS, ...SIX_TEXT_PAIRS].map(key).filter((k) => !checked.has(k))).toEqual([]);
});

/**
 * The agreement screen and the legal pages (M4 Task 7, src/legal/Agreement.tsx exports them): the terms, T0 in bold, TL1, the
 * headings and the privacy notice in --ink on --sheet; M133 with M131 and the copyright in --muted on --sheet; M129 and Back in
 * --accent on --sheet; M128 in --sheet on --accent. The backdrop, --margin, holds no text. Each is a checked pair, in both themes.
 */
test.each(['dawn', 'lamplight'] as const)('%s: every text pair the agreement screen and the legal pages draw is a checked pair, at 4.5:1', async (t) => {
  const { LEGAL_TEXT_PAIRS } = await import('@/legal/Agreement');
  const key = ([fg, bg]: [string, Bg]) => `${fg} on ${bgName(bg)}`;
  const checked = new Set(TEXT_PAIRS.map(key));
  expect(LEGAL_TEXT_PAIRS.length).toBeGreaterThan(0);
  expect(LEGAL_TEXT_PAIRS.map(key).filter((k) => !checked.has(k))).toEqual([]);
  for (const [fg, bg] of LEGAL_TEXT_PAIRS) expect(contrast(tokens[t][fg], tokens[t][bg]), `${t} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
});

function mixed(t: Tokens, bg: Bg): string {
  if (typeof bg === 'string') return t[bg];
  const p = bg.percent / 100;
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const out = [1, 3, 5].map((i) => Math.round(ch(t[bg.mix], i) * p + ch(t[bg.over], i) * (1 - p)));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}
const bgName = (bg: Bg) => (typeof bg === 'string' ? bg : `${bg.mix} ${bg.percent}% over ${bg.over}`);

test.each(['dawn', 'lamplight'] as const)('%s: every text pair the app uses meets WCAG AA (4.5:1)', (t) => {
  for (const [fg, bg] of TEXT_PAIRS) {
    expect(contrast(tokens[t][fg], mixed(tokens[t], bg)), `${t} ${fg} on ${bgName(bg)}`).toBeGreaterThanOrEqual(4.5);
  }
});

test('the components set text only in colours whose pairs are checked above', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = resolve(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx$/.test(f) && !/\.test\./.test(f)) files.push(p);
    }
  };
  walk(resolve(process.cwd(), 'src'));
  const checked = new Set(TEXT_PAIRS.map(([fg]) => fg));
  const used = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bcolor: '(?:var\()?(--[\w-]+)\)?'/g)) used.add(m[1]);
  }
  expect(used.size).toBeGreaterThan(0);
  expect([...used].filter((c) => !checked.has(c))).toEqual([]);
});

test.each(['dawn', 'lamplight'] as const)('the lantern and nudge colours differ in %s', (t) => {
  expect(tokens[t]['--lantern']).not.toBe(tokens[t]['--nudge']);
});

test('font variables name the bundled families', () => {
  expect(css).toMatch(/--font-ui:\s*'Figtree Variable'/);
  expect(css).toMatch(/--font-voice:\s*'Newsreader Variable'/);
});

test('applyTheme sets data-theme on the root element', () => {
  applyTheme('lamplight');
  expect(document.documentElement.dataset.theme).toBe('lamplight');
  applyTheme('dawn');
  expect(document.documentElement.dataset.theme).toBe('dawn');
});

test('the page carries the dawn theme from its first paint, before any script runs', () => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
  expect(html).toMatch(/<html\b[^>]*\bdata-theme="dawn"/);
});

/**
 * The 3D graph's graphics (Task 18): every tier's colour and every colour of the live layer (its links, the active habit and its
 * particles, a habit already worked) against the canvas's own background, --sheet, at 3:1 or more in both themes (WCAG 1.4.11).
 * Computed here from the token values, with this file's own contrast, not graph-colours.ts's.
 */
test.each(['dawn', 'lamplight'] as const)('%s: every tier and live-layer colour of the 3D graph stands 3:1 against the canvas', async (t) => {
  const { graphColours, graphicColours } = await import('@/ui/map/graph-colours');
  const p = tokens[t] as unknown as Parameters<typeof graphColours>[0];
  const colours = graphicColours(graphColours(p));
  expect(Object.keys(colours).sort()).toEqual(['history', 'link', 'lit', 'tier e1', 'tier e2', 'tier e3', 'tier t', 'tier u1', 'tier u2', 'tier u3', 'topic']);
  const low = Object.entries(colours)
    .map(([name, c]) => ({ name, c, ratio: contrast(c.toUpperCase(), tokens[t]['--sheet']) }))
    .filter((x) => x.ratio < 3);
  expect(low).toEqual([]);
});

test('main.tsx imports the zod configuration before anything else', () => {
  const main = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8');
  const imports = main.split('\n').filter((l) => l.startsWith('import '));
  expect(imports[0]).toBe("import './zod-config';");
});
