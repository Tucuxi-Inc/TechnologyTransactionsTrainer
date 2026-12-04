// @vitest-environment node
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import type { Plugin } from 'vite';
import { cardIndex, cardIndexSource, contentIndex, DEPTH_PREFIX, recordFileFor, wantsTestContent } from '../../vite-card-index.ts';
import { unpackDepth } from '@/content/depth';
import type { DepthEntry, DepthProse } from '@/content/depth';
import { rawTestContent, rawTestOrchestration, testDepth } from '@/test-content';
import { tempPrefix } from '@/test-temp';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A content folder (cards/ and scenarios/) holding the frozen content, and orchestration.json in cards/ when given. */
function fixtureRoot(orch?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), `${tempPrefix('app')}depth-`));
  made.push(root);
  mkdirSync(join(root, 'cards'));
  mkdirSync(join(root, 'scenarios'));
  const raw = rawTestContent();
  for (const c of raw.cards as { id: string }[]) writeFileSync(join(root, 'cards', `${c.id}.json`), JSON.stringify(c));
  for (const s of raw.scenarios as { id: string }[]) writeFileSync(join(root, 'scenarios', `${s.id}.json`), JSON.stringify(s));
  if (orch !== undefined) writeFileSync(join(root, 'cards', 'orchestration.json'), typeof orch === 'string' ? orch : JSON.stringify(orch));
  return root;
}

type Mod = { compact: unknown[]; depth: Record<string, DepthEntry[]>; packedDepth: unknown; depthBodies: Record<string, unknown>; testDepth: Record<string, DepthEntry[]>; testDepthProse: Record<string, Record<string, DepthProse>>; marks: unknown };
/** The virtual module's exports, from its source; each depth body is kept as the specifier it imports. */
function moduleOf(source: string): Mod {
  const out: Record<string, unknown> = {};
  const body = source.replace(/^export const (\w+) =/gm, 'exports.$1 =').replace(/\(\) => import\(("[^"]+")\)/g, '$1');
  new Function('exports', body)(out);
  if ('packedDepth' in out) out.depth = unpackDepth(out.packedDepth);
  return out as Mod;
}

/** Every text of every depth statement in a file. */
function depthTexts(file: unknown): string[] {
  const out: string[] = [];
  for (const d of (file as { depth: Record<string, Record<string, unknown>[]>[] }).depth) {
    for (const part of ['in_full_when', 'lightly_when', 'not_at_all_when']) {
      for (const s of d[part] as Record<string, unknown>[]) for (const k of ['text', 'does', 'instead_says', 'gives_up', 'note_for_later']) if (typeof s[k] === 'string') out.push(s[k] as string);
    }
  }
  return out;
}

describe("each card's mark, which a session's kept cards are checked against", () => {
  const stampsOf = (root: string) => (moduleOf(contentIndex(root, () => {}).source) as unknown as { stamps: Record<string, string> }).stamps;

  test('every card has one; the same content gives the same marks in every build; a change to a body or to its statements changes that card’s alone', () => {
    const orch = rawTestOrchestration();
    const a = stampsOf(fixtureRoot(orch));
    const ids = (rawTestContent().cards as { id: string }[]).map((c) => c.id).sort();
    expect(Object.keys(a).sort()).toEqual(ids);
    for (const m of Object.values(a)) expect(m).toMatch(/^[0-9a-f]{16}$/);
    expect(new Set(Object.values(a)).size).toBe(ids.length);
    // Another build of the same content, made later: the same marks (nothing of the time or the folder goes into one).
    expect(stampsOf(fixtureRoot(orch))).toStrictEqual(a);
    // A body changed: that card's mark only.
    const root = fixtureRoot(orch);
    const file = join(root, 'cards', 'why-now.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), one_line: 'A changed line.' }));
    const b = stampsOf(root);
    expect(b['why-now']).not.toBe(a['why-now']);
    for (const id of ids.filter((x) => x !== 'why-now')) expect(b[id], id).toBe(a[id]);
    // A habit's statements changed (one statement's words): that habit's mark only. Without the file, every habit with statements changes.
    const { prose } = testDepth();
    const habit = Object.keys(prose)[0];
    const statement = Object.keys(prose[habit])[0];
    const text = Object.values(prose[habit][statement]).find((t) => typeof t === 'string' && t.length > 20)!;
    const changed = JSON.parse(JSON.stringify(orch).split(JSON.stringify(text).slice(1, -1)).join('A different statement of the same habit, long enough.'));
    const c = stampsOf(fixtureRoot(changed));
    expect(c[habit]).not.toBe(a[habit]);
    for (const id of ids.filter((x) => x !== habit)) expect(c[id], id).toBe(a[id]);
    const none = stampsOf(fixtureRoot());
    for (const h of Object.keys(prose)) expect(none[h]).not.toBe(a[h]);
  });
});

describe('the build gives the depth index and one chunk of statements per habit', () => {
  test("the index module holds ids and tags and no statement's text", () => {
    const orch = rawTestOrchestration();
    const warned: string[] = [];
    const built = contentIndex(fixtureRoot(orch), (l) => warned.push(l));
    const mod = moduleOf(built.source);
    const { index, prose } = testDepth();
    expect(warned).toEqual([]);
    expect(mod.depth).toStrictEqual(index);
    // One dynamic import per habit with statements, each of its own module.
    expect(mod.depthBodies).toStrictEqual(Object.fromEntries(Object.keys(index).map((h) => [h, `${DEPTH_PREFIX}${encodeURIComponent(h)}`])));
    expect(built.source).toContain(`() => import(${JSON.stringify(`${DEPTH_PREFIX}why-now`)})`);
    const texts = depthTexts(orch);
    expect(texts.length).toBe(19);
    for (const t of texts) expect(built.source, t).not.toContain(t);
    for (const w of ['in_full_when', 'lightly_when', 'not_at_all_when', 'note_for_later', 'gives_up', 'instead_says']) expect(built.source, w).not.toContain(w);
    // Each habit's module holds its own statements' words and no other habit's.
    for (const habit of Object.keys(index)) {
      const own = built.depthSource(habit);
      expect(moduleOf(own.replace(/^export default /, 'export const default_ = ')) as unknown as { default_: unknown }).toStrictEqual({ default_: prose[habit] });
      for (const [other, words] of Object.entries(prose)) {
        for (const p of Object.values(words)) for (const t of Object.values(p)) if (t.length > 20) expect(own.includes(t), `${habit} holds ${other}'s "${t}"`).toBe(other === habit);
      }
    }
    expect(() => built.depthSource('liability-caps')).toThrow(/no depth statements/);
    // The file's ids hold the schema's list names; the module carries the app's ids, never those.
    expect(built.source).toContain('"zq42orchard"');
    for (const habit of Object.keys(index)) expect(built.depthSource(habit)).not.toMatch(/_when/);
  });

  test('a file that fails its check leaves the index empty and warns once', () => {
    const orch = JSON.parse(JSON.stringify(rawTestOrchestration()));
    orch.depth[0].lightly_when[0].tags = [{ dimension: 'time', pole: 'short' }, { dimension: 'time', pole: 'ample' }];
    const warned: string[] = [];
    const built = contentIndex(fixtureRoot(orch), (l) => warned.push(l));
    const mod = moduleOf(built.source);
    expect(mod.depth).toStrictEqual({});
    expect(mod.depthBodies).toStrictEqual({});
    expect(mod.marks).toStrictEqual({});
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatch(/^cards\/orchestration\.json fails its check, so neither its trigger marks nor its depth statements are used: depth\[why-now\] lightly_when "why-now.lightly_when.zq41ferry": two tags of the dimension "time"/);
    for (const t of depthTexts(orch)) expect(built.source).not.toContain(t);
    // Ids that would share an app id: the same, one line, and no marks either.
    const dup = JSON.parse(JSON.stringify(rawTestOrchestration()));
    dup.depth[1].lightly_when[0].id = 'offer-a-yes-if.lightly_when.zq41ferry';
    const w4: string[] = [];
    const shared = moduleOf(contentIndex(fixtureRoot(dup), (l) => w4.push(l)).source);
    expect([shared.depth, shared.depthBodies, shared.marks]).toStrictEqual([{}, {}, {}]);
    expect(w4).toHaveLength(1);
    expect(w4[0]).toContain('is also the app\'s id for');
    // Not JSON: the same, one line.
    const w2: string[] = [];
    const bad = moduleOf(contentIndex(fixtureRoot('{ not json'), (l) => w2.push(l)).source);
    expect([bad.depth, bad.depthBodies]).toStrictEqual([{}, {}]);
    expect(w2).toHaveLength(1);
    expect(w2[0]).toMatch(/^cards\/orchestration\.json could not be read as JSON, so neither its trigger marks nor its depth statements are used: /);
    // No file: nothing, and no warning.
    const w3: string[] = [];
    const none = moduleOf(cardIndexSource(fixtureRoot(), (l) => w3.push(l)));
    expect([none.depth, none.depthBodies, w3]).toStrictEqual([{}, {}, []]);
  });

  test("the end-to-end build's index and statements come from the frozen content, only when its folder is given", () => {
    const withTest = moduleOf(contentIndex(fixtureRoot(), () => {}, { testContentRoot: join(import.meta.dirname, '..', 'test-content') }).source);
    const { index, prose } = testDepth();
    expect(withTest.testDepth).toStrictEqual(index);
    expect(withTest.testDepthProse).toStrictEqual(prose);
    // The real content's own index stays its own.
    expect(withTest.depth).toStrictEqual({});
    const without = moduleOf(cardIndexSource(fixtureRoot()));
    expect([without.testDepth, without.testDepthProse]).toStrictEqual([{}, {}]);
  });

  /** The plugin's own resolveId and load, called as Vite calls them. */
  const hooks = (plugin: Plugin) => ({
    resolve: (id: string) => (plugin.resolveId as (id: string) => string | null)(id),
    load: (id: string) => (plugin.load as (id: string) => string | null)(id),
  });

  test('a habit id holding "?", "#" and a space goes into its module id encoded, and comes back whole', () => {
    const ODD = 'odd ?habit# id';
    const root = fixtureRoot();
    // A teaching habit card under that id, and a depth statement on it.
    const card = JSON.parse(JSON.stringify((rawTestContent().cards as { id: string }[]).find((c) => c.id === 'why-now')));
    card.id = ODD;
    writeFileSync(join(root, 'cards', 'odd.json'), JSON.stringify(card));
    const orch = JSON.parse(JSON.stringify(rawTestOrchestration()));
    orch.depth.push({ card: ODD, in_full_when: [{ id: 'odd.in_full_when.zq49odd', text: 'A made-up statement on a card with an odd id', tags: [], from: 'expert' }], lightly_when: [], not_at_all_when: [] });
    writeFileSync(join(root, 'cards', 'orchestration.json'), JSON.stringify(orch));
    const warned: string[] = [];
    const plugin = cardIndex(root, { testContent: false, warn: (l) => warned.push(l) });
    const { resolve, load } = hooks(plugin);
    const mod = moduleOf(load(resolve('virtual:ttt-card-index')!)!);
    expect(warned).toEqual([]);
    const spec = mod.depthBodies[ODD] as string;
    expect(spec).toBe(`${DEPTH_PREFIX}${encodeURIComponent(ODD)}`);
    expect(spec).not.toMatch(/[?# ]/);
    const resolved = resolve(spec)!;
    expect(load(resolved)).toBe(`export default ${JSON.stringify({ zq49odd: { when: 'A made-up statement on a card with an odd id' } })};\n`);
    // Every other habit too, by the same path.
    for (const h of ['why-now', 'offer-a-yes-if']) expect(load(resolve(mod.depthBodies[h] as string)!)).toContain('"zq4');
  });

  test('a normal build and a dev start do not read the test content; the end-to-end build and Vitest do', () => {
    expect(wantsTestContent({})).toBe(false);
    expect(wantsTestContent({ VITE_E2E: '0' })).toBe(false);
    expect(wantsTestContent({ VITE_E2E: '1' })).toBe(true);
    expect(wantsTestContent({ VITEST: 'true' })).toBe(true);
    // Off: a test content folder that is not there is never read, and the index is built.
    const missing = join(fixtureRoot(), 'no-such-test-content');
    const off = hooks(cardIndex(fixtureRoot(rawTestOrchestration()), { testContent: false, testContentRoot: missing, warn: () => {} }));
    const offMod = moduleOf(off.load(off.resolve('virtual:ttt-card-index')!)!);
    expect([offMod.testDepth, offMod.testDepthProse]).toStrictEqual([{}, {}]);
    expect(Object.keys(offMod.depth).length).toBe(3);
    // On: the frozen content's index is there.
    const on = hooks(cardIndex(fixtureRoot(), { testContent: true, testContentRoot: join(import.meta.dirname, '..', 'test-content'), warn: () => {} }));
    expect(moduleOf(on.load(on.resolve('virtual:ttt-card-index')!)!).testDepth).toStrictEqual(testDepth().index);
    // On, and the folder cannot be read: it throws, naming it (an end-to-end build without its test content is no build).
    const broken = hooks(cardIndex(fixtureRoot(), { testContent: true, testContentRoot: missing, warn: () => {} }));
    expect(() => broken.load(broken.resolve('virtual:ttt-card-index')!)).toThrow(/no-such-test-content/);
  });

  /** A build through the plugin's own hooks, as Vite calls them: resolved config, the index module, then the written bundle. */
  function buildWith(root: string, warn: (line: string) => void) {
    const recordDir = join(root, 'records');
    const plugin = cardIndex(root, { testContent: false, warn, recordDir });
    (plugin.configResolved as (c: unknown) => void)({ command: 'build', root, build: { outDir: 'dist' } });
    (plugin.buildStart as () => void)();
    const { resolve, load } = hooks(plugin);
    const source = load(resolve('virtual:ttt-card-index')!)!;
    (plugin.writeBundle as (o: unknown, b: unknown) => void)({}, { 'assets/index-x.js': { type: 'chunk', isEntry: true, fileName: 'assets/index-x.js' }, 'assets/why-now-y.js': { type: 'chunk', isEntry: false, fileName: 'assets/why-now-y.js' } });
    return { mod: moduleOf(source), record: JSON.parse(readFileSync(recordFileFor(recordDir, join(root, 'dist')), 'utf8')) };
  }
  const hashOf = (root: string) => createHash('sha256').update(readFileSync(join(root, 'cards', 'orchestration.json'))).digest('hex');

  test('a build over a folder whose orchestration file fails its check still builds, with one warning, and records that it refused it', () => {
    const orch = JSON.parse(JSON.stringify(rawTestOrchestration()));
    orch.depth[0].lightly_when[0].does = 'Says the timing is wrong';
    const root = fixtureRoot(orch);
    const warned: string[] = [];
    const { mod, record } = buildWith(root, (l) => warned.push(l));
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatch(/^cards\/orchestration\.json fails its check, so neither its trigger marks nor its depth statements are used: /);
    expect([mod.depth, mod.depthBodies, mod.marks]).toStrictEqual([{}, {}, {}]);
    expect(mod.compact.length).toBe(4);
    expect(record).toStrictEqual({ accepted: false, habits: 0, file: hashOf(root), entry: 'assets/index-x.js' });
  });

  test('a build that takes the file records how many habits it made chunks of; with no file, it records none', () => {
    const root = fixtureRoot(rawTestOrchestration());
    const warned: string[] = [];
    expect(buildWith(root, (l) => warned.push(l)).record).toStrictEqual({ accepted: true, habits: 3, file: hashOf(root), entry: 'assets/index-x.js' });
    expect(warned).toEqual([]);
    expect(buildWith(fixtureRoot(), () => {}).record).toStrictEqual({ accepted: false, habits: 0, file: null, entry: 'assets/index-x.js' });
    // The record holds no text and no id of the file.
    const text = readFileSync(recordFileFor(join(root, 'records'), join(root, 'dist')), 'utf8');
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['accepted', 'entry', 'file', 'habits']);
    expect(text).not.toMatch(/zq4|why-now|offer|affected/);
  });
});
