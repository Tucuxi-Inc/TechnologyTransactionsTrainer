// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { cardIndexSource, recordFileFor } from '../../vite-card-index.ts';
import type { DepthBuildRecord } from '../../vite-card-index.ts';
import { mapRecordFileFor } from '../../vite-map-layout.ts';
import type { MapBuildRecord } from '../../vite-map-layout.ts';
import { vocabularySource } from '../../vite-vocabulary.ts';
import { valueFromText } from '../../scripts/env-value.mjs';
import { buildCatalog } from '@/content/catalog';
import { compactOf, isCardFile, sampleCardIds } from '@/content/compact';
import type { CompactCard } from '@/content/compact';
import { loadContent, rawFromModules } from '@/content/load';
import { CardSchema } from '@/content/schema';
import { marksFrom, orchestrationCardsOf } from '@/content/trigger-marks';
import { marksForLines } from '@/content/marks';
import type { TriggerMarks } from '@/content/marks';
import { EMPTY_MARK_MESSAGE, TRIGGER_KINDS } from '@/content/orchestration';
import { contentJson } from '../../e2e-prod/content-files.ts';
import { rawTestContent, rawTestOrchestration } from '@/test-content';
import { FORCE_LESS_MARKER } from '@/dev/force-less';
import { tempPrefix } from '@/test-temp';

// The frozen content: habits offer-a-yes-if, who-else-is-affected, why-now (two when_to_use lines each); topic liability-caps.
const A = 'offer-a-yes-if';
const B = 'who-else-is-affected';
// Words and phrases that exist only in the fixture's orchestration file.
const BRANCH_WHEN = 'The lighthouse keeper signs only at low tide';
const BRANCH_WHY = 'Quartermaster ledgers outlast every harbour pilot';
const CALLS_TEXT = 'A zymurgyquell clause arrives on the eve of signing';
const DEPTH_TEXT = 'Nothing about the glassblower changes the bargain';
const ONLY_HERE = 'zymurgyquell';

function orchestration(triggers: unknown = [{ card: A, when_to_use: [{ kind: 'observable', mixed: false }, null] }, { card: B, when_to_use: [null, null] }]) {
  return {
    version: 1,
    pairs: [{ orchestrator: A, orchestrated: B }],
    patterns: [
      {
        card: A,
        calls_it_in: [{ text: CALLS_TEXT, tags: [], from: 'expert', kind: 'observable', mixed: false }],
        branches: [{ id: 'br-1', when: BRANCH_WHEN, tags: [], calls_in: [B], leaves_out: [], why: BRANCH_WHY, from: 'expert' }],
        self_questions: [{ text: 'Who signs the pilot ledger at dusk?', from: 'expert' }],
      },
    ],
    depth: [{ card: A, in_full_when: [{ id: 'd-1', text: DEPTH_TEXT, tags: [], from: 'expert' }], lightly_when: [], not_at_all_when: [] }],
    provenance: { reviewed: false },
    triggers,
  };
}

const here = fileURLToPath(new URL('.', import.meta.url));
const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A content folder (cards/ and scenarios/) holding the frozen content, and orchestration.json in cards/ when given. */
function fixtureRoot(orch?: unknown | string): string {
  const root = mkdtempSync(join(tmpdir(), `${tempPrefix('app')}marks-`));
  made.push(root);
  mkdirSync(join(root, 'cards'));
  mkdirSync(join(root, 'scenarios'));
  const raw = rawTestContent();
  for (const c of raw.cards as { id: string }[]) writeFileSync(join(root, 'cards', `${c.id}.json`), JSON.stringify(c));
  for (const s of raw.scenarios as { id: string }[]) writeFileSync(join(root, 'scenarios', `${s.id}.json`), JSON.stringify(s));
  if (orch !== undefined) writeFileSync(join(root, 'cards', 'orchestration.json'), typeof orch === 'string' ? orch : JSON.stringify(orch));
  return root;
}

/** The virtual module's exports, from its source. */
function moduleOf(source: string): { compact: CompactCard[]; eager: unknown[]; marks: TriggerMarks } {
  const out: Record<string, unknown> = {};
  new Function('exports', source.replace(/^export const (\w+) =/gm, 'exports.$1 ='))(out);
  return out as never;
}

const compactOfRaw = () => (rawTestContent().cards as unknown[]).map((c) => compactOf(CardSchema.parse(c), 'x.json'));

describe('orchestration.json is never a card', () => {
  test('isCardFile refuses the order file and the orchestration file, and takes any other .json file', () => {
    expect(isCardFile('orchestration.json')).toBe(false);
    expect(isCardFile('_order.json')).toBe(false);
    expect(isCardFile('why-now.json')).toBe(true);
    expect(isCardFile('orchestration.json.bak')).toBe(false);
    expect(isCardFile('my-orchestration.json')).toBe(true);
  });

  test('the build index of a folder holding one has one compact entry per card file and nothing from it', () => {
    const warned: string[] = [];
    const mod = moduleOf(cardIndexSource(fixtureRoot(orchestration()), (l) => warned.push(l)));
    expect(mod.compact.map((c) => c.id).sort()).toEqual((rawTestContent().cards as { id: string }[]).map((c) => c.id).sort());
    expect(mod.compact.map((c) => c.file)).not.toContain('orchestration.json');
    expect(warned).toEqual([]);
  });

  test('the vocabulary of a folder holding one has no word found only in it', () => {
    const root = fixtureRoot(orchestration());
    const words = moduleOf(vocabularySource(root)) as unknown as { words: string[] };
    expect(words.words).not.toContain(ONLY_HERE);
    expect(words.words.length).toBeGreaterThan(50);
    // The same folder with the file moved into a card's own text would add it: the probe can see.
    expect(vocabularySource(root)).toBe(vocabularySource(fixtureRoot()));
  });

  test('rawFromModules (the loader and the whole-set reader) takes it as no card', () => {
    const raw = rawFromModules(
      { '../../../cards/why-now.json': { id: 'why-now' }, '../../../cards/orchestration.json': orchestration() },
      {},
      {},
    );
    expect(raw.cards).toEqual([{ id: 'why-now' }]);
  });

  test('the production end-to-end helpers read only card files from cards/, by the rule isCardFile states', () => {
    const root = fixtureRoot(orchestration());
    writeFileSync(join(root, 'cards', '_order.json'), JSON.stringify({ habits: [], closes_with: null, other_side: null }));
    const cards = contentJson(root, 'cards') as { id: string }[];
    const files = readdirSync(join(root, 'cards'));
    expect(files).toContain('orchestration.json');
    expect(cards.map((c) => `${c.id}.json`)).toEqual(files.filter(isCardFile).sort());
    expect(cards.every((c) => typeof c.id === 'string')).toBe(true);
    expect((contentJson(root, 'scenarios') as unknown[]).length).toBe(rawTestContent().scenarios.length);
  });

  test('the whole-set reader and the lazy card chunks exclude it in their globs', () => {
    for (const file of ['whole-set.ts', 'bundled.ts']) {
      const src = readFileSync(join(here, file), 'utf8');
      expect(src, file).toContain("'!../../../cards/orchestration.json'");
    }
  });
});

describe('the build takes the trigger marks, and of the rest only the depth index (vite-card-index.test.ts)', () => {
  test('a file that passes gives its marks, a card with every line unmarked left out', () => {
    const mod = moduleOf(cardIndexSource(fixtureRoot(orchestration())));
    expect(mod.marks).toStrictEqual({ [A]: [{ kind: 'observable', mixed: false }, null] });
  });

  test('no statement text, pattern id or field name of the file is in the module source', () => {
    const source = cardIndexSource(fixtureRoot(orchestration()));
    for (const t of [BRANCH_WHEN, BRANCH_WHY, CALLS_TEXT, DEPTH_TEXT, 'pilot ledger', 'br-1', 'calls_it_in', 'branches', 'self_questions', 'in_full_when', 'pairs', 'orchestrator']) {
      expect(source, t).not.toContain(t);
    }
    // A depth statement's id is in the depth index by design; its text is not.
    expect(source).toContain('"d-1"');
  });

  test('no file: no marks and no warning', () => {
    const warned: string[] = [];
    expect(moduleOf(cardIndexSource(fixtureRoot(), (l) => warned.push(l))).marks).toStrictEqual({});
    expect(warned).toEqual([]);
  });

  test('a list whose length differs from its card\'s lines drops the whole set, with one warning naming the problem', () => {
    const warned: string[] = [];
    const bad = orchestration([
      { card: A, when_to_use: [{ kind: 'observable', mixed: false }, null] },
      { card: B, when_to_use: [{ kind: 'diagnostic', mixed: false }] },
    ]);
    const mod = moduleOf(cardIndexSource(fixtureRoot(bad), (l) => warned.push(l)));
    expect(mod.marks).toStrictEqual({});
    expect(mod.compact.length).toBe(4);
    expect(warned).toEqual([`cards/orchestration.json fails its check, so neither its trigger marks nor its depth statements are used: triggers[1]: card "${B}" has 2 when_to_use lines; the list has 1`]);
  });

  test('a file that is not JSON: no marks, one warning, and the index is still built', () => {
    const warned: string[] = [];
    const mod = moduleOf(cardIndexSource(fixtureRoot('{ not json'), (l) => warned.push(l)));
    expect(mod.marks).toStrictEqual({});
    expect(mod.compact.length).toBe(4);
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatch(/^cards\/orchestration\.json could not be read as JSON, so neither its trigger marks nor its depth statements are used: /);
  });

  test('marksFrom never applies a failing set in part, and copies only the two fields', () => {
    const cards = orchestrationCardsOf(compactOfRaw());
    const ok = marksFrom(orchestration([{ card: A, when_to_use: [{ mixed: true }, { kind: 'diagnostic' }] }]), cards);
    expect(ok).toStrictEqual({ marks: { [A]: [{ mixed: true }, { kind: 'diagnostic' }] }, problems: [] });
    const partBad = marksFrom(orchestration([{ card: A, when_to_use: [{ mixed: true }, null] }, { card: 'ghost', when_to_use: [] }]), cards);
    expect(partBad.marks).toStrictEqual({});
    expect(partBad.problems).toHaveLength(1);
  });

  test('orchestrationCardsOf gives the teachable cards with their lines, and the topics', () => {
    const cards = orchestrationCardsOf(compactOfRaw());
    expect(cards.teachable().map((c) => [c.id, c.when_to_use?.length]).sort()).toEqual([[A, 2], [B, 2], ['why-now', 2]]);
    expect(cards.topics().map((c) => c.id)).toEqual(['liability-caps']);
    const sampleOnly = compactOfRaw().map((c) => (c.id === B ? { ...c, sample_only: true as const } : c));
    expect(orchestrationCardsOf(sampleOnly).teachable().map((c) => c.id)).not.toContain(B);
  });
});

describe('the marks reach a loaded content, and only through the loader and the catalog', () => {
  const marks: TriggerMarks = { [A]: [{ kind: 'observable', mixed: false }, null] };

  test('loadContent carries them per card; withScenarios keeps them; none without the option', () => {
    const content = loadContent(rawTestContent(), { marks });
    expect(content.triggerMarks?.(A)).toStrictEqual(marks[A]);
    expect(content.triggerMarks?.(B)).toBeNull();
    expect(content.triggerMarks?.('liability-caps')).toBeNull();
    expect(content.triggerMarks?.('ghost')).toBeNull();
    expect(content.withScenarios([]).triggerMarks?.(A)).toStrictEqual(marks[A]);
    expect(loadContent(rawTestContent()).triggerMarks?.(A)).toBeNull();
  });

  test('a list that is not one per line of the card is not used', () => {
    const content = loadContent(rawTestContent(), { marks: { [A]: [{ kind: 'observable', mixed: false }] } });
    expect(content.triggerMarks?.(A)).toBeNull();
    expect(marksForLines({ constructor: [null] } as never, 'constructor', 1)).toStrictEqual([null]);
    expect(marksForLines({}, 'constructor', 1)).toBeNull();
    expect(marksForLines({}, '__proto__', 0)).toBeNull();
  });

  test('a catalog built with marks hands them to every content it loads', async () => {
    const raw = rawTestContent();
    const sample = new Set(sampleCardIds(raw.scenarios));
    const catalog = buildCatalog({
      compact: raw.cards.map((c) => compactOf(CardSchema.parse(c), `${(c as { id: string }).id}.json`)),
      scenarios: raw.scenarios,
      order: raw.order,
      eager: raw.cards.filter((c) => sample.has((c as { id: string }).id)),
      fetchCard: async (file) => JSON.parse(JSON.stringify(raw.cards.find((c) => `${(c as { id: string }).id}.json` === file))),
      marks,
    });
    expect((await catalog.load([A, B])).triggerMarks?.(A)).toStrictEqual(marks[A]);
    expect(catalog.sampleContent().triggerMarks?.(A)).toStrictEqual(sample.has(A) ? marks[A] : null);
  });
});

// A real export of the full set, when TTT_CARDS_EXPORT names its folder (read only, by path; never copied). Skipped
// when the variable is unset or the folder holds no orchestration file.
const SCRATCH = process.env.TTT_CARDS_EXPORT ?? '';
describe.skipIf(SCRATCH === '' || !existsSync(join(SCRATCH, 'cards', 'orchestration.json')))('a real export of the full set (TTT_CARDS_EXPORT)', () => {
  // Only what holds for any valid export: it is read with no warning, it is no card, every mark it yields is one of the
  // two fields with their own values, and none of its statements' text is in the index.
  test('its index has one entry per card file, gives no warning, yields only whitelisted marks, and takes no text of the file', () => {
    const warned: string[] = [];
    const source = cardIndexSource(SCRATCH, (l) => warned.push(l));
    const mod = moduleOf(source);
    const file = JSON.parse(readFileSync(join(SCRATCH, 'cards', 'orchestration.json'), 'utf8'));
    expect(warned).toEqual([]);
    expect(mod.compact.length).toBe(readdirSync(join(SCRATCH, 'cards')).filter(isCardFile).length);
    expect(mod.compact.map((c) => c.file)).not.toContain('orchestration.json');
    const isMark = (m: unknown) =>
      m === null
      || (typeof m === 'object' && !Array.isArray(m) && Object.keys(m).length > 0
        && Object.entries(m).every(([k, v]) => (k === 'kind' && (TRIGGER_KINDS as readonly unknown[]).includes(v)) || (k === 'mixed' && typeof v === 'boolean')));
    for (const [card, list] of Object.entries(mod.marks)) {
      expect(mod.compact.some((c) => c.id === card), card).toBe(true);
      expect(list.filter((m) => !isMark(m)), card).toEqual([]);
    }
    // A statement may quote a card's own words, which the index carries by design: those are not looked for.
    const cardText = readdirSync(join(SCRATCH, 'cards')).filter(isCardFile).map((n) => readFileSync(join(SCRATCH, 'cards', n), 'utf8')).join('\n');
    const branches = file.patterns
      .flatMap((p: { branches: { when: string; why: string }[] }) => p.branches.flatMap((b) => [b.when, b.why]))
      .map((t: string) => JSON.stringify(t).slice(1, -1))
      .filter((t: string) => !cardText.includes(t));
    expect(branches.filter((t: string) => source.includes(t))).toEqual([]);
  });
});

describe('the orchestration schema stays out of the browser', () => {
  /** Every module of src/ the entry (main.tsx) reaches by a static value import: no `import type`, no dynamic import(). */
  function staticGraph(entry: string): Set<string> {
    const src = join(here, '..');
    const seen = new Set<string>();
    const resolve = (from: string, spec: string): string | null => {
      const base = spec.startsWith('@/') ? join(src, spec.slice(2)) : spec.startsWith('.') ? join(from, '..', spec) : null;
      if (base === null) return null;
      return [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((f) => existsSync(f) && statSync(f).isFile()) ?? null;
    };
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+'([^']+)'/gms)) {
        const next = resolve(file, m[1]);
        if (next) walk(next);
      }
      for (const m of text.matchAll(/^import\s+'([^']+)'/gm)) {
        const next = resolve(file, m[1]);
        if (next) walk(next);
      }
    };
    walk(join(src, entry));
    return seen;
  }

  test('neither the schema module nor the build-side marks reader is reached by a static value import from the entry', () => {
    const graph = [...staticGraph('main.tsx')].map((f) => f.slice(join(here, '..').length + 1));
    expect(graph).toContain('content/bundled.ts');
    expect(graph).toContain('content/load.ts');
    expect(graph).toContain('content/marks.ts');
    expect(graph).not.toContain('content/orchestration.ts');
    expect(graph).not.toContain('content/trigger-marks.ts');
    // The depth index and prose: read at run time through depth.ts; the build-side reader is never reached.
    expect(graph).toContain('content/depth.ts');
    expect(graph).not.toContain('content/orchestration-index.ts');
  });

  test('the bundle check names the empty-mark message as the schema writes it', () => {
    expect(readFileSync(join(here, '../../scripts/check-bundle.mjs'), 'utf8')).toContain(JSON.stringify(EMPTY_MARK_MESSAGE).slice(1, -1));
  });
});

describe('the bundle check', () => {
  const script = join(here, '../../scripts/check-bundle.mjs');
  /** The policy tag of the app's index.html, as written there. */
  const APP_CSP_META = readFileSync(join(here, '../../index.html'), 'utf8').match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/)![0];
  // The card whose reasoning the check probes for, outside the sample: an extra habit card the fixture adds.
  const PROBE = 'Plain words of the probe card reasoning sit in its own chunk';
  /**
   * `record`: what the build says it did with the file, written where the check looks (TTT_BUILD_RECORD_DIR) under the name the
   * plugin gives it. By default, with a file: taken, as many habits as its depth entries, this file's hash and this entry chunk.
   * null: no record.
   */
  function fixture(orch: unknown | undefined, inEntry = '', chunks: Record<string, string> = {}, record?: Partial<DepthBuildRecord> | null, mapRecord?: Partial<MapBuildRecord> | null): { root: string; dist: string } {
    const root = fixtureRoot(orch);
    const extra = JSON.parse(JSON.stringify((rawTestContent().cards as { id: string; kind: string }[]).find((c) => c.id === 'why-now')));
    extra.id = 'zz-probe';
    extra.criteria[0].reasoning = PROBE;
    writeFileSync(join(root, 'cards', 'zz-probe.json'), JSON.stringify(extra));
    const dist = join(root, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    // The built page carries the app's own policy, as a real build's does (the check compares the two).
    writeFileSync(join(dist, 'index.html'), `${APP_CSP_META}<script type="module" crossorigin src="/assets/index.js"></script>`);
    writeFileSync(join(dist, 'assets', 'index.js'), `console.log(${JSON.stringify(inEntry)});`);
    // Every card body in its own chunk, as the build makes them.
    for (const c of [...(rawTestContent().cards as { id: string }[]), extra]) writeFileSync(join(dist, 'assets', `${c.id}.js`), `export default ${JSON.stringify(c)};`);
    for (const [name, text] of Object.entries(chunks)) writeFileSync(join(dist, 'assets', name), text);
    const orchFile = join(root, 'cards', 'orchestration.json');
    if (record !== null && existsSync(orchFile)) {
      const depth = typeof orch === 'object' && orch !== null ? ((orch as { depth?: unknown[] }).depth ?? []) : [];
      const full: DepthBuildRecord = { accepted: true, habits: depth.length, file: createHash('sha256').update(readFileSync(orchFile)).digest('hex'), entry: 'assets/index.js', ...record };
      const file = recordFileFor(join(root, 'records'), dist);
      mkdirSync(join(root, 'records'), { recursive: true });
      writeFileSync(file, JSON.stringify(full));
    }
    // What the build says of the habit map: by default, not reached. null: no record.
    if (mapRecord !== null) {
      mkdirSync(join(root, 'records'), { recursive: true });
      writeFileSync(mapRecordFileFor(join(root, 'records'), dist), JSON.stringify({ imported: false, entry: 'assets/index.js', ...mapRecord }));
    }
    return { root, dist };
  }
  /** `via`: run the check through this path to it (a symlink), keeping that path as its own, so its app folder is that path's. */
  const run = (f: { root: string; dist: string }, via?: string, extraEnv: Record<string, string> = {}) => {
    try {
      return { code: 0, out: execFileSync('node', via === undefined ? [script, f.dist] : ['--preserve-symlinks-main', via, f.dist], { env: { ...process.env, TTT_CONTENT_ROOT: f.root, TTT_BUILD_RECORD_DIR: join(f.root, 'records'), ...extraEnv }, encoding: 'utf8', stdio: 'pipe' }) };
    } catch (e) {
      const err = e as { status: number; stdout: string; stderr: string };
      return { code: err.status, out: `${err.stdout}${err.stderr}` };
    }
  };

  // The runner's cloud token (scripts/ttt-suite/src/cloud.ts): its name, and its value when the checking process has it.
  const CLOUD_VAR = 'TTT_DEV_OLLAMA_CLOUD_KEY';
  const FAKE_CLOUD_VALUE = 'tok_FAKE_cloudvalue_0123456789abcdef';

  test("fails a build that holds the cloud token's variable name, and says which file", () => {
    const r = run(fixture(undefined, `x ${CLOUD_VAR} y`));
    expect(r.code).toBe(1);
    expect(r.out).toContain(`FAIL: assets/index.js contains the name ${CLOUD_VAR}`);
  });

  test("fails a build that holds the cloud token's value when the checking process has it, without printing it", () => {
    const r = run(fixture(undefined, '', { 'late.js': `var a = "${FAKE_CLOUD_VALUE}";` }), undefined, { [CLOUD_VAR]: FAKE_CLOUD_VALUE });
    expect(r.code).toBe(1);
    expect(r.out).toContain(`FAIL: assets/late.js contains the cloud key's value (${CLOUD_VAR})`);
    expect(r.out).not.toContain(FAKE_CLOUD_VALUE);
  });

  test('passes a build with neither the name nor the value of the cloud token, with the value set in the checking process', () => {
    const r = run(fixture(undefined, ''), undefined, { [CLOUD_VAR]: FAKE_CLOUD_VALUE });
    expect(r.code).toBe(0);
    expect(r.out).toContain('and the cloud key');
    expect(r.out).not.toContain(FAKE_CLOUD_VALUE);
  });

  test("fails a build whose page carries a policy other than index.html's, or none, or two, and passes the same policy", () => {
    expect(run(fixture(undefined, '')).code).toBe(0);
    const page = (html: string) => {
      const f = fixture(undefined, '');
      writeFileSync(join(f.dist, 'index.html'), `${html}<script type="module" crossorigin src="/assets/index.js"></script>`);
      return run(f);
    };
    const widened = page(APP_CSP_META.replace('https://api.anthropic.com', 'https://api.anthropic.com https://api.openai.com'));
    expect(widened.code).toBe(1);
    expect(widened.out).toContain("FAIL: the built page's Content-Security-Policy is not index.html's");
    for (const [html, count] of [['', 0], [APP_CSP_META + APP_CSP_META, 2]] as const) {
      const r = page(html);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL: index.html has ${count} Content-Security-Policy tags, not one`);
    }
  });

  test('fails a build whose one policy tag has a policy it cannot read: single-quoted, or with no content', () => {
    const page = (html: string) => {
      const f = fixture(undefined, '');
      writeFileSync(join(f.dist, 'index.html'), `${html}<script type="module" crossorigin src="/assets/index.js"></script>`);
      return run(f);
    };
    const singleQuoted = `<meta http-equiv="Content-Security-Policy" content='default-src *' />`;
    const noContent = '<meta http-equiv="Content-Security-Policy" />';
    for (const html of [singleQuoted, noContent]) {
      const r = page(html);
      expect(r.code, html).toBe(1);
      expect(r.out, html).toContain('FAIL: index.html has a Content-Security-Policy tag whose policy cannot be read');
    }
  });

  test('fails a build that holds the development switch (the marker of src/dev/force-less.ts), in the entry chunk or any other, and says which file', () => {
    for (const where of ['entry', 'other'] as const) {
      const text = `var s = "${FORCE_LESS_MARKER}";`;
      const r = where === 'entry' ? run(fixture(undefined, text)) : run(fixture(undefined, '', { 'late.js': text }));
      expect(r.code, where).toBe(1);
      expect(r.out, where).toContain(`FAIL: assets/${where === 'entry' ? 'index' : 'late'}.js contains the development switch (marker ${FORCE_LESS_MARKER})`);
    }
    // A build without it passes.
    expect(run(fixture(undefined, '')).code).toBe(0);
  });

  // The bundle check's own reader (scripts/env-value.mjs), on its own. Its agreement with the runner's reader, line by line, is
  // tested where both are visible, beside the runner.
  test("the bundle check's reader takes the last definition of the cloud variable and cuts an inline comment after a plain or quoted value", () => {
    const V = 'tok_MADEUP_a1b2c3';
    // The last definition wins, and a later empty one does not undo it.
    const many = `${CLOUD_VAR}=first\n${CLOUD_VAR}=second # c\n${CLOUD_VAR}=\n`;
    expect(valueFromText(many, CLOUD_VAR)).toBe('second');
    // The awkward ones the old check read differently: an inline comment, and a quoted value followed by a comment.
    expect(valueFromText(`${CLOUD_VAR}=${V} # c`, CLOUD_VAR)).toBe(V);
    expect(valueFromText(`${CLOUD_VAR}="${V}" # c`, CLOUD_VAR)).toBe(V);
  });

  test('with orchestration.json beside the cards it counts only card files, and passes a build that holds none of its text', () => {
    const r = run(fixture(orchestration(), '', { 'depth-a.js': `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT } })};` }));
    expect(r.out).toContain('5 cards)');
    expect(r.out).toMatch(/none of [1-9]\d* phrases of orchestration\.json's pattern statements, and 1 phrases of its depth statements/);
    expect(r.code).toBe(0);
  });

  test.each([BRANCH_WHEN, BRANCH_WHY, CALLS_TEXT, DEPTH_TEXT])('fails a build that holds the statement text "%s"', (text) => {
    const r = run(fixture(orchestration(), `a ${text} b`));
    expect(r.code).toBe(1);
    expect(r.out).toContain('contains text of the orchestration file');
  });

  test.each(['calls_it_in', 'self_questions', 'in_full_when', 'not_at_all_when', 'note_for_later', 'reworded_at_review', 'detail_confirmed', 'detail_reworded_at_review', EMPTY_MARK_MESSAGE])('fails a build that holds the schema\'s own "%s", with or without the file', (word) => {
    for (const orch of [orchestration(), undefined]) {
      const r = run(fixture(orch, `x ${word} y`));
      expect(r.code).toBe(1);
      expect(r.out).toContain("the orchestration file's schema");
    }
  });

  test('a file whose statements give no phrase long enough to sample fails with its own message', () => {
    const f = orchestration();
    f.patterns[0].calls_it_in[0].text = 'Too short to sample.';
    f.patterns[0].branches[0].when = 'Short, too.';
    f.patterns[0].branches[0].why = 'Also short.';
    f.patterns[0].self_questions[0].text = 'Short?';
    f.depth[0].in_full_when[0].text = 'Short here.';
    const r = run(fixture(f));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^FAIL: .*orchestration\.json holds no statement text to look for: the orchestration check would look at nothing$/m);
    expect(r.out).not.toContain('ReferenceError');
  });

  // A second habit's depth statement, for the rule that a chunk holds one habit's statements.
  const OTHER_DEPTH = 'The ropewalk foreman counts every coil twice';
  const withTwoHabits = () => {
    const f = orchestration();
    (f.depth as unknown[]).push({ card: B, in_full_when: [], lightly_when: [{ id: 'd-2', text: OTHER_DEPTH, tags: [], does: 'Counts the coils once more', from: 'expert' }], not_at_all_when: [] });
    return f;
  };

  test("a depth statement's text in a chunk of its own habit's statements passes, and the pass line counts the chunk", () => {
    const r = run(fixture(withTwoHabits(), '', { 'depth-a.js': `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT } })};`, 'depth-b.js': `export default ${JSON.stringify({ 'd-2': { when: OTHER_DEPTH } })};` }));
    expect(r.out).toContain('2 phrases of its depth statements only in a chunk of their own habit\'s (2 such chunks)');
    expect(r.code).toBe(0);
  });

  // The habit map: whether a map chunk is required is the build's own record, never a scan of the source.
  const MAP_CHUNK = 'export const layout={nodes:[{id:`x`,row:`t`,modelAdditions:!1}]};';
  test('a build that reached the habit map and has no map chunk fails, and one with its own map chunk passes', () => {
    const none = run(fixture(undefined, '', {}, undefined, { imported: true }));
    expect(none.code).toBe(1);
    expect(none.out).toContain('FAIL: no chunk holds the habit map');
    const ok = run(fixture(undefined, '', { 'map.js': MAP_CHUNK, 'three.js': THREE_CHUNK }, undefined, { imported: true }));
    expect(ok.out).toContain('the habit map is a chunk of its own');
    expect(ok.code).toBe(0);
  });

  // The 3D view's library (M3 Task 17): its own chunk, required once the build reached the map, and its size reported. Since Task
  // 18 the graph library and its sprite text are in it too (scripts/three-chunk.mjs).
  const THREE_CHUNK = 'if(typeof window<`u`){window.__THREE__=`187`};x.linkDirectionalParticles(4);y._genCanvas()';
  test('the 3D library is its own chunk, loaded only when the 3D view opens: in the entry or the map chunk it fails, and missing it fails', () => {
    const ok = run(fixture(undefined, '', { 'map.js': MAP_CHUNK, 'three.js': THREE_CHUNK }, undefined, { imported: true }));
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/the 3D library is a chunk of its own \(assets\/three\.js, \d+ bytes, \d+ gzipped\)/);
    const none = run(fixture(undefined, '', { 'map.js': MAP_CHUNK }, undefined, { imported: true }));
    expect(none.code).toBe(1);
    expect(none.out).toContain('FAIL: no chunk holds the 3D library');
    const inEntry = run(fixture(undefined, THREE_CHUNK, { 'map.js': MAP_CHUNK }, undefined, { imported: true }));
    expect(inEntry.code).toBe(1);
    expect(inEntry.out).toContain('is the entry chunk and holds the 3D library');
    const inMap = run(fixture(undefined, '', { 'map.js': MAP_CHUNK + THREE_CHUNK }, undefined, { imported: true }));
    expect(inMap.code).toBe(1);
    expect(inMap.out).toContain("holds the habit map's layout and the 3D library");
  });

  test("the e2e build's list of the 3D view's screen positions fails a normal build", () => {
    const r = run(fixture(undefined, 'el.setAttribute("data-e2e-places",x)'));
    expect(r.code).toBe(1);
    expect(r.out).toContain('contains "data-e2e-places"');
  });

  test('a build that did not reach the habit map needs no map chunk, and the map in the entry chunk fails either way', () => {
    const none = run(fixture(undefined));
    expect(none.out).toContain('this build did not reach the habit map');
    expect(none.code).toBe(0);
    const inEntry = run(fixture(undefined, MAP_CHUNK, {}, undefined, { imported: false }));
    expect(inEntry.code).toBe(1);
    expect(inEntry.out).toContain('is the entry chunk and holds the habit map');
  });

  test("a build with no map record, or one of another build's, fails", () => {
    const missing = run(fixture(undefined, '', {}, undefined, null));
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('whether it reached the habit map');
    const other = run(fixture(undefined, '', {}, undefined, { entry: 'assets/other.js' }));
    expect(other.code).toBe(1);
    expect(other.out).toContain('describes another build');
  });

  test("a chunk holding two habits' depth statements fails", () => {
    const r = run(fixture(withTwoHabits(), '', { 'depth-ab.js': `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT }, 'd-2': { when: OTHER_DEPTH } })};` }));
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL: assets/depth-ab.js contains depth statements of more than one habit');
  });

  test('a chunk is named by its path in the build being checked, whether the app folder\'s path is longer or shorter than the build\'s', () => {
    const twoInOne = `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT }, 'd-2': { when: OTHER_DEPTH } })};`;
    /** An app folder at `appDir` (the check, and what it reads beside it, linked from the real app), and a build at `distDir`. */
    const at = (appDir: string, distDir: string) => {
      mkdirSync(join(appDir, 'scripts'), { recursive: true });
      symlinkSync(script, join(appDir, 'scripts', 'check-bundle.mjs'));
      // The script's one neighbour (the shared reader of a variable's value).
      symlinkSync(join(here, '../../scripts/env-value.mjs'), join(appDir, 'scripts', 'env-value.mjs'));
      // And the rule for the habit map's chunk.
      symlinkSync(join(here, '../../scripts/map-chunk.mjs'), join(appDir, 'scripts', 'map-chunk.mjs'));
      // And the rule for the 3D library's chunk.
      symlinkSync(join(here, '../../scripts/three-chunk.mjs'), join(appDir, 'scripts', 'three-chunk.mjs'));
      symlinkSync(join(here, '../../e2e'), join(appDir, 'e2e'));
      symlinkSync(join(here, '..'), join(appDir, 'src'));
      // The page whose policy the built one is compared with.
      symlinkSync(join(here, '../../index.html'), join(appDir, 'index.html'));
      const f = fixture(withTwoHabits(), '', { 'depth-ab.js': twoInOne });
      mkdirSync(join(distDir, '..'), { recursive: true });
      // The same build, moved to distDir; its record follows it (the record is named by the build's folder).
      renameSync(f.dist, distDir);
      renameSync(recordFileFor(join(f.root, 'records'), f.dist), recordFileFor(join(f.root, 'records'), distDir));
      renameSync(mapRecordFileFor(join(f.root, 'records'), f.dist), mapRecordFileFor(join(f.root, 'records'), distDir));
      return run({ root: f.root, dist: distDir }, join(appDir, 'scripts', 'check-bundle.mjs'));
    };
    const base = mkdtempSync(join(tmpdir(), `${tempPrefix('app')}paths-`));
    made.push(base);
    const deep = (top: string) => join(top, ...Array.from({ length: 12 }, (_, i) => `a-rather-long-folder-name-${i}`));
    const cases = [
      { appDir: deep(join(base, 'long-app')), distDir: join(base, 'd', 'dist') },
      { appDir: join(base, 'a'), distDir: join(deep(join(base, 'long-dist')), 'dist') },
    ];
    expect(cases[0].appDir.length).toBeGreaterThan(join(cases[0].distDir, 'assets', 'depth-ab.js').length);
    expect(cases[1].appDir.length).toBeLessThan(cases[1].distDir.length);
    for (const c of cases) {
      const r = at(c.appDir, c.distDir);
      expect(r.code, c.appDir).toBe(1);
      expect(r.out, c.appDir).toContain('FAIL: assets/depth-ab.js contains depth statements of more than one habit');
    }
  });

  test("a depth statement's text in the entry chunk fails, and a pattern's text fails in any chunk", () => {
    const entry = run(fixture(withTwoHabits(), `x ${OTHER_DEPTH} y`));
    expect(entry.code).toBe(1);
    expect(entry.out).toContain("FAIL: assets/index.js is the entry chunk and contains text of the orchestration file's depth statements");
    const pattern = run(fixture(withTwoHabits(), '', { 'depth-a.js': `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT, x: BRANCH_WHY } })};` }));
    expect(pattern.code).toBe(1);
    expect(pattern.out).toContain('FAIL: assets/depth-a.js contains text of the orchestration file ("Quartermaster');
  });

  test("the test content's depth statements, their text or the app's ids for them, fail a normal build in any chunk", () => {
    const testFile = rawTestOrchestration() as { depth: { not_at_all_when: { id: string; text: string }[] }[] };
    const st = testFile.depth[0].not_at_all_when[0];
    for (const leak of [st.text, st.id.slice(st.id.lastIndexOf('.') + 1)]) {
      const r = run(fixture(orchestration(), '', { 'some-chunk.js': `console.log(${JSON.stringify(leak)});` }));
      expect(r.code, leak).toBe(1);
      expect(r.out, leak).toContain("FAIL: assets/some-chunk.js contains the test content's depth statements");
    }
  });

  test('the depth rule fails a build in which no chunk holds a phrase of the depth statements', () => {
    const r = run(fixture(withTwoHabits()));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^FAIL: no chunk of .* holds a phrase of .*orchestration\.json's depth statements: the depth rule would look at nothing$/m);
  });

  // A pattern's text that also stands inside a depth statement, in a field that is not the one the depth rule samples it by.
  const LONGER = 'The harbour master reads the whole manifest aloud before any crate is lifted';
  const withShared = () => {
    const f = withTwoHabits();
    (f.depth[0] as { lightly_when: unknown[] }).lightly_when.push({ id: 'd-3', text: LONGER, tags: [], does: `Says that ${BRANCH_WHY.toLowerCase()} and moves on`, from: 'expert' });
    // The branch's why, as the pattern holds it, lower-cased the way the depth statement holds it.
    (f.patterns[0].branches[0] as { why: string }).why = BRANCH_WHY.toLowerCase();
    return f;
  };
  const chunkA = `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT }, 'd-3': { when: LONGER, does: `Says that ${BRANCH_WHY.toLowerCase()} and moves on` } })};`;
  const chunkB = `export default ${JSON.stringify({ 'd-2': { when: OTHER_DEPTH } })};`;

  test("a pattern phrase that stands in a habit's depth text is held to the depth rule with that habit as its owner", () => {
    const shared = BRANCH_WHY.toLowerCase();
    // In its own habit's chunk: allowed, and counted among the depth phrases (2 statements' phrases and this one).
    const own = run(fixture(withShared(), '', { 'depth-a.js': chunkA, 'depth-b.js': chunkB }));
    expect(own.out).toContain("4 phrases of its depth statements only in a chunk of their own habit's (2 such chunks)");
    expect(own.code).toBe(0);
    // In the entry chunk: refused.
    const entry = run(fixture(withShared(), `x ${shared} y`, { 'depth-a.js': chunkA, 'depth-b.js': chunkB }));
    expect(entry.code).toBe(1);
    expect(entry.out).toContain("FAIL: assets/index.js is the entry chunk and contains text of the orchestration file's depth statements (\"" + shared.slice(0, 40));
    // In another habit's chunk: refused.
    const other = run(fixture(withShared(), '', { 'depth-a.js': chunkA, 'depth-b.js': `${chunkB}\nconsole.log(${JSON.stringify(shared)});` }));
    expect(other.code).toBe(1);
    expect(other.out).toContain('FAIL: assets/depth-b.js contains depth statements of more than one habit');
    // A pattern phrase in no depth text is still allowed nowhere, a depth chunk included.
    const nowhere = run(fixture(withShared(), '', { 'depth-a.js': `${chunkA}\nconsole.log(${JSON.stringify(CALLS_TEXT)});`, 'depth-b.js': chunkB }));
    expect(nowhere.code).toBe(1);
    expect(nowhere.out).toContain('FAIL: assets/depth-a.js contains text of the orchestration file ("A zymurgyquell');
  });

  test("a phrase that stands in two habits' depth text belongs to both, so either habit's chunk may hold it", () => {
    const f = withTwoHabits();
    // B's statement quotes A's whole text inside a longer field: A's phrase is in B's chunk by right.
    const quoting = `Counts again because ${DEPTH_TEXT.toLowerCase()} here`;
    const lower = { ...f, depth: f.depth };
    (lower.depth[0] as { in_full_when: { text: string }[] }).in_full_when[0].text = DEPTH_TEXT.toLowerCase();
    (lower.depth[1] as { lightly_when: { does: string }[] }).lightly_when[0].does = quoting;
    const r = run(fixture(lower, '', { 'depth-a.js': `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT.toLowerCase() } })};`, 'depth-b.js': `export default ${JSON.stringify({ 'd-2': { when: OTHER_DEPTH, does: quoting } })};` }));
    expect(r.out).not.toContain('more than one habit');
    expect(r.code).toBe(0);
  });

  describe('what the build says it did with the file', () => {
    const chunks = () => ({ 'depth-a.js': `export default ${JSON.stringify({ 'd-1': { when: DEPTH_TEXT } })};`, 'depth-b.js': `export default ${JSON.stringify({ 'd-2': { when: OTHER_DEPTH } })};` });

    test('taken: the depth rule holds, and the build must have as many depth chunks as habits', () => {
      expect(run(fixture(withTwoHabits(), '', chunks())).code).toBe(0);
      const short = run(fixture(withTwoHabits(), '', { 'depth-a.js': chunks()['depth-a.js'] }));
      expect(short.code).toBe(1);
      expect(short.out).toContain('the build made the statements of 2 habits into chunks, and 1 chunks of');
    });

    test('refused: the build passes with no depth chunk, says the app ships without the file, and fails on any of its text', () => {
      const refused = { accepted: false, habits: 0 };
      const r = run(fixture(withTwoHabits(), '', {}, refused));
      expect(r.code).toBe(0);
      expect(r.out).toContain("orchestration.json was refused by the build or gave no habit, so the app ships without it: none of ");
      // Its depth text in a chunk of its own is now text the build did not take.
      const leak = run(fixture(withTwoHabits(), '', { 'depth-a.js': chunks()['depth-a.js'] }, refused));
      expect(leak.code).toBe(1);
      expect(leak.out).toContain("FAIL: assets/depth-a.js contains text of the orchestration file's depth statements (\"Nothing about the glassblower");
      expect(leak.out).toContain('which this build did not take');
      // And a pattern's text, as before.
      expect(run(fixture(withTwoHabits(), `x ${CALLS_TEXT} y`, {}, refused)).code).toBe(1);
      // Taken with no habit is the same as refused.
      expect(run(fixture(withTwoHabits(), '', {}, { accepted: true, habits: 0 })).code).toBe(0);
    });

    test('a file on disk and no record, or a record of another build or another version of the file, fails', () => {
      const none = run(fixture(withTwoHabits(), '', chunks(), null));
      expect(none.code).toBe(1);
      expect(none.out).toMatch(/^FAIL: the build did not say what it did with .*orchestration\.json: no readable record at /m);
      const other = run(fixture(withTwoHabits(), '', chunks(), { entry: 'assets/index-0ld.js' }));
      expect(other.code).toBe(1);
      expect(other.out).toContain('describes another build');
      const stale = run(fixture(withTwoHabits(), '', chunks(), { file: 'f'.repeat(64) }));
      expect(stale.code).toBe(1);
      expect(stale.out).toContain('describes another version of');
      const junk = run(fixture(withTwoHabits(), '', chunks(), { habits: -1 }));
      expect(junk.code).toBe(1);
      expect(junk.out).toContain('is not one this check can read');
    });

    test('no file: no record needed', () => {
      expect(run(fixture(undefined, '', {}, null)).code).toBe(0);
    });
  });

  test('with no orchestration.json, the rule passes and says it looked at nothing', () => {
    const r = run(fixture(undefined, BRANCH_WHEN));
    expect(r.code).toBe(0);
    expect(r.out).toContain('5 cards)');
    expect(r.out).toContain('no orchestration.json beside the cards, so no orchestration text to look for');
  });
});
