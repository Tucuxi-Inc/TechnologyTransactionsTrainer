// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { isCardFile, ORCHESTRATION_FILE } from '@/content/compact';
import { kindOf, unpackDepth, usable } from '@/content/depth';
import { compactOf } from '@/content/compact';
import { appId, depthFrom, packDepth } from '@/content/orchestration-index';
import { orchestrationCardsOf } from '@/content/trigger-marks';
import { CardSchema, PointDepthSchema } from '@/content/schema';
import { rawTestContent, rawTestOrchestration } from '@/test-content';
import { depthBlockOf } from '@/engine/less-point';

// The frozen content: habits offer-a-yes-if, who-else-is-affected, why-now; topic liability-caps.
type Statement = Record<string, unknown> & { id: string; text: string };
type File = { depth: { card: string; in_full_when: Statement[]; lightly_when: Statement[]; not_at_all_when: Statement[] }[] } & Record<string, unknown>;
const file = (): File => JSON.parse(JSON.stringify(rawTestOrchestration()));
const cards = () => orchestrationCardsOf((rawTestContent().cards as unknown[]).map((c) => compactOf(CardSchema.parse(c), 'x.json')));
const entryOf = (f: File, card: string) => f.depth.find((d) => d.card === card)!;

describe('depthFrom', () => {
  test('a file that fails its check gives no index, no prose and its problems', () => {
    const f = file();
    // One statement names the banned word; every other part of the file is valid.
    entryOf(f, 'why-now').lightly_when[0].does = 'Says the timing is wrong and moves on';
    const r = depthFrom(f, cards());
    expect(r.index).toStrictEqual({});
    expect(r.prose).toStrictEqual({});
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toContain('why-now.lightly_when.zq41ferry');
    // The same file without that word passes whole: the failure above is the check's, not the reader's.
    expect(depthFrom(file(), cards()).problems).toEqual([]);
    expect(Object.keys(depthFrom(file(), cards()).index).sort()).toEqual(['offer-a-yes-if', 'who-else-is-affected', 'why-now']);
    // Not an object at all, and a card the set does not hold: the same.
    expect(depthFrom('not a file', cards())).toMatchObject({ index: {}, prose: {} });
    const ghost = file();
    ghost.depth.push({ card: 'ghost', in_full_when: [{ id: 'g-1', text: 'A ghost habit holds a statement here', tags: [], from: 'expert' }], lightly_when: [], not_at_all_when: [] });
    const g = depthFrom(ghost, cards());
    expect(g.index).toStrictEqual({});
    expect(g.prose).toStrictEqual({});
    expect(g.problems).toEqual(['depth[3]: card "ghost" is not a card']);
  });

  test('each depth statement becomes one entry with its level, tags, whose call it is, whose detail and whether a model placed it', () => {
    const f = file();
    // Variants the fixture does not hold: a model's statement the expert confirmed, a model's detail on the expert's call, and a placement a model made.
    Object.assign(entryOf(f, 'why-now').lightly_when[0], { confirmed: true });
    Object.assign(entryOf(f, 'why-now').not_at_all_when[1], { detail_from: 'model', placement_from: 'model' });
    Object.assign(entryOf(f, 'who-else-is-affected').in_full_when[0], { placement_from: 'model' });
    const { index, problems } = depthFrom(f, cards());
    expect(problems).toEqual([]);
    expect(index).toStrictEqual({
      'why-now': [
        { id: 'zq41ferry', level: 'lightly', tags: [], call: 'confirmed', detail: 'confirmed', placed: false },
        { id: 'zq42orchard', level: 'none', instead: 'sign', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false },
        { id: 'zq43kiln', level: 'none', instead: 'proceed', tags: [{ dimension: 'time', pole: 'short' }], call: 'expert', detail: 'model', placed: true },
      ],
      'offer-a-yes-if': [
        { id: 'zq44lantern', level: 'lightly', tags: [{ dimension: 'resources', pole: 'scarce' }, { dimension: 'time', pole: 'short' }], call: 'expert', detail: 'expert', placed: false },
        { id: 'zq46kite', level: 'lightly', tags: [{ dimension: 'stakes', pole: 'low' }], call: 'confirmed', detail: 'confirmed', placed: false, reworded: true },
      ],
      'who-else-is-affected': [
        { id: 'zq45bridge', level: 'full', tags: [{ dimension: 'stakes', pole: 'high' }], call: 'expert', detail: 'expert', placed: true },
        { id: 'zq47weir', level: 'none', instead: 'defer', tags: [{ dimension: 'time', pole: 'short' }], call: 'expert', detail: 'confirmed', placed: false, detailReworded: true },
      ],
    });
    // The fixture as it stands: the model's lightly statement is the model's call, unconfirmed.
    expect(depthFrom(file(), cards()).index['why-now'][0]).toMatchObject({ call: 'model', detail: 'model', placed: false });
  });

  test("a confirmed statement's detail is confirmed, whatever its own detail_from says", () => {
    const f = file();
    Object.assign(entryOf(f, 'why-now').lightly_when[0], { confirmed: true });
    expect(depthFrom(f, cards()).index['why-now'][0]).toMatchObject({ call: 'confirmed', detail: 'confirmed' });
    const g = file();
    Object.assign(entryOf(g, 'why-now').lightly_when[0], { confirmed: true, detail_from: 'model' });
    expect(depthFrom(g, cards()).index['why-now'][0]).toMatchObject({ call: 'confirmed', detail: 'confirmed' });
    // Confirmed in the fixture's own statement too, and an unconfirmed model's statement is a model's throughout.
    expect(depthFrom(file(), cards()).index['offer-a-yes-if'][1]).toMatchObject({ call: 'confirmed', detail: 'confirmed' });
    expect(depthFrom(file(), cards()).index['why-now'][0]).toMatchObject({ call: 'model', detail: 'model' });
  });

  test("a statement of his whose model-drafted detail he confirmed has a confirmed detail and his call", () => {
    const f = file();
    expect(depthFrom(f, cards()).index['who-else-is-affected'][1]).toMatchObject({ call: 'expert', detail: 'confirmed' });
    // Without the confirmation the same statement keeps a model's detail, with the call his.
    delete entryOf(f, 'who-else-is-affected').not_at_all_when[0].detail_confirmed;
    delete entryOf(f, 'who-else-is-affected').not_at_all_when[0].detail_reworded_at_review;
    expect(depthFrom(f, cards()).index['who-else-is-affected'][1]).toStrictEqual({ id: 'zq47weir', level: 'none', instead: 'defer', tags: [{ dimension: 'time', pole: 'short' }], call: 'expert', detail: 'model', placed: false });
  });

  test('reworded marks reach the entry, and only where the file sets them', () => {
    const { index } = depthFrom(file(), cards());
    const kite = index['offer-a-yes-if'][1];
    expect(kite.reworded).toBe(true);
    expect(kite.detailReworded).toBeUndefined();
    const weir = index['who-else-is-affected'][1];
    expect(weir.detailReworded).toBe(true);
    expect(weir.reworded).toBeUndefined();
    // Every other entry carries neither key at all.
    for (const e of Object.values(index).flat().filter((x) => x !== kite && x !== weir)) {
      expect(Object.hasOwn(e, 'reworded'), e.id).toBe(false);
      expect(Object.hasOwn(e, 'detailReworded'), e.id).toBe(false);
    }
    // A statement confirmed without rewording has no mark; one on a statement in full reaches its entry as well.
    const f = file();
    Object.assign(entryOf(f, 'who-else-is-affected').in_full_when[0], { from: 'model', confirmed: true, reworded_at_review: true });
    expect(depthFrom(f, cards()).index['who-else-is-affected'][0]).toMatchObject({ level: 'full', call: 'confirmed', detail: 'confirmed', reworded: true });
    delete entryOf(f, 'offer-a-yes-if').lightly_when[1].reworded_at_review;
    expect(Object.hasOwn(depthFrom(f, cards()).index['offer-a-yes-if'][1], 'reworded')).toBe(false);
  });

  test('entries keep file order: in full, then lightly, then not at all', () => {
    const f = file();
    const w = entryOf(f, 'why-now');
    w.in_full_when.push({ id: 'why-now.in_full_when.zq46extra', text: 'A made-up full statement on the why-now card', tags: [], from: 'expert' });
    expect(depthFrom(f, cards()).index['why-now'].map((e) => e.level)).toEqual(['full', 'lightly', 'none', 'none']);
  });

  test('the prose of a statement holds its text and only the fields its level has', () => {
    const f = file();
    const { prose } = depthFrom(f, cards());
    const w = entryOf(f, 'why-now');
    const sign = w.not_at_all_when[0];
    expect(prose['why-now']['zq42orchard']).toStrictEqual({
      when: sign.text,
      instead: 'sign',
      insteadSays: sign.instead_says,
      givesUp: sign.gives_up,
      noteForLater: sign.note_for_later,
    });
    expect(prose['why-now']['zq41ferry']).toStrictEqual({ when: w.lightly_when[0].text, does: w.lightly_when[0].does });
    expect(prose['who-else-is-affected']['zq45bridge']).toStrictEqual({ when: entryOf(f, 'who-else-is-affected').in_full_when[0].text });
    // Each habit's prose holds that habit's statements alone.
    expect(Object.keys(prose).sort()).toEqual(['offer-a-yes-if', 'who-else-is-affected', 'why-now']);
    expect(Object.keys(prose['why-now']).sort()).toEqual(['zq41ferry', 'zq42orchard', 'zq43kiln']);
    expect(Object.keys(prose['offer-a-yes-if'])).toEqual(['zq44lantern', 'zq46kite']);
    expect(Object.keys(prose['who-else-is-affected']).sort()).toEqual(['zq45bridge', 'zq47weir']);
  });

  test('the index holds no statement text and none of the schema\'s field names', () => {
    const f = file();
    const json = JSON.stringify(depthFrom(f, cards()).index);
    for (const d of f.depth) for (const s of [...d.in_full_when, ...d.lightly_when, ...d.not_at_all_when]) {
      for (const k of ['text', 'does', 'instead_says', 'gives_up', 'note_for_later']) if (typeof s[k] === 'string') expect(json).not.toContain(s[k] as string);
    }
    for (const w of ['in_full_when', 'lightly_when', 'not_at_all_when', 'note_for_later', 'gives_up', 'instead_says', 'placement_from', 'detail_from']) expect(json).not.toContain(w);
  });

  test('a habit whose three lists are empty has no entry', () => {
    const f = file();
    // The check refuses an entry with all three lists empty; a habit with no depth entry at all is the case that passes.
    f.depth = f.depth.filter((d) => d.card !== 'offer-a-yes-if');
    const r = depthFrom(f, cards());
    expect(r.problems).toEqual([]);
    expect(Object.hasOwn(r.index, 'offer-a-yes-if')).toBe(false);
    expect(Object.hasOwn(r.prose, 'offer-a-yes-if')).toBe(false);
    expect(Object.keys(r.index).sort()).toEqual(['who-else-is-affected', 'why-now']);
    // And an entry whose lists are all empty fails the whole file, so no habit gets one.
    const empty = file();
    Object.assign(entryOf(empty, 'offer-a-yes-if'), { lightly_when: [] });
    expect(depthFrom(empty, cards())).toMatchObject({ index: {}, prose: {}, problems: ['depth[offer-a-yes-if]: all three lists are empty'] });
  });

  test("the app's id for a statement is the end of the file's id", () => {
    expect(appId('why-now.not_at_all_when.zq42orchard')).toBe('zq42orchard');
    expect(appId('a.b.c.d')).toBe('d');
    expect(appId('no-dot-here')).toBe('no-dot-here');
    expect(appId('ends-in-a-dot.')).toBe('');
    const f = file();
    const { index, prose } = depthFrom(f, cards());
    const fileIds = f.depth.flatMap((d) => [...d.in_full_when, ...d.lightly_when, ...d.not_at_all_when].map((s) => s.id));
    const appIds = Object.values(index).flat().map((e) => e.id);
    expect(appIds.sort()).toEqual(fileIds.map(appId).sort());
    // Each app id joins back to exactly one file id by its ending.
    for (const id of appIds) expect(fileIds.filter((x) => x.endsWith(`.${id}`))).toHaveLength(1);
    expect(Object.values(prose).flatMap((p) => Object.keys(p)).sort()).toEqual(appIds.sort());
    // No app id holds a list name, and the tail is used whatever its shape: a short one and one with no dot at all.
    for (const id of appIds) expect(id).not.toMatch(/_when/);
    entryOf(f, 'who-else-is-affected').in_full_when[0].id = 'x';
    entryOf(f, 'offer-a-yes-if').lightly_when[0].id = 'offer-a-yes-if.lightly_when.7';
    expect(Object.values(depthFrom(f, cards()).index).flat().map((e) => e.id).sort()).toEqual(['7', 'x', 'zq41ferry', 'zq42orchard', 'zq43kiln', 'zq46kite', 'zq47weir']);
  });

  test('two statements that would share an app id refuse the file', () => {
    const f = file();
    // Distinct file ids on two cards, the same tail.
    entryOf(f, 'offer-a-yes-if').lightly_when[0].id = 'offer-a-yes-if.lightly_when.zq42orchard';
    const r = depthFrom(f, cards());
    expect(r.index).toStrictEqual({});
    expect(r.prose).toStrictEqual({});
    expect(r.problems).toEqual([
      'depth[offer-a-yes-if] lightly_when[0] "offer-a-yes-if.lightly_when.zq42orchard": the app\'s id for it, "zq42orchard", is also the app\'s id for depth[why-now] not_at_all_when[0] "why-now.not_at_all_when.zq42orchard"',
    ]);
  });

  test('an id that ends in a dot refuses the file', () => {
    const f = file();
    entryOf(f, 'why-now').not_at_all_when[1].id = 'why-now.not_at_all_when.';
    const r = depthFrom(f, cards());
    expect(r).toMatchObject({ index: {}, prose: {} });
    expect(r.problems).toEqual(['depth[why-now] not_at_all_when[1] "why-now.not_at_all_when.": the app\'s id for it (the text after the last ".") is empty']);
  });

  test("an app id holding one of the schema's words refuses the file", () => {
    for (const id of ['why-now.x.in_full_when', 'note_for_later', 'why-now.lightly_when']) {
      const f = file();
      entryOf(f, 'why-now').lightly_when[0].id = id;
      const r = depthFrom(f, cards());
      expect(r.index, id).toStrictEqual({});
      expect(r.problems, id).toHaveLength(1);
      expect(r.problems[0], id).toContain("holds the schema's word");
    }
  });
});

describe('the packed index', () => {
  /** The real cards and orchestration file beside the app, when they are there: compared by property, no text quoted. */
  const realRoot = join(import.meta.dirname, '..', '..', '..');
  const realFile = join(realRoot, 'cards', ORCHESTRATION_FILE);
  const realDepth = () => {
    const dir = join(realRoot, 'cards');
    const compact = readdirSync(dir).filter(isCardFile).map((n) => compactOf(CardSchema.parse(JSON.parse(readFileSync(join(dir, n), 'utf8'))), n));
    return depthFrom(JSON.parse(readFileSync(realFile, 'utf8')), orchestrationCardsOf(compact));
  };

  const sameEntryByEntry = (index: ReturnType<typeof depthFrom>['index']) => {
    const back = unpackDepth(JSON.parse(JSON.stringify(packDepth(index))));
    expect(Object.keys(back)).toEqual(Object.keys(index));
    for (const habit of Object.keys(index)) {
      expect(back[habit].length, habit).toBe(index[habit].length);
      index[habit].forEach((e, i) => expect(back[habit][i], `${habit} ${e.id}`).toStrictEqual(e));
    }
  };

  test('packing and unpacking give back the same index', () => {
    // The fixture, with every field away from its usual value somewhere.
    const f = file();
    Object.assign(entryOf(f, 'why-now').lightly_when[0], { confirmed: true });
    Object.assign(entryOf(f, 'why-now').not_at_all_when[1], { detail_from: 'model', placement_from: 'model' });
    Object.assign(entryOf(f, 'who-else-is-affected').in_full_when[0], { placement_from: 'model' });
    const { index } = depthFrom(f, cards());
    expect(Object.values(index).flat().some((e) => e.placed)).toBe(true);
    expect(Object.values(index).flat().some((e) => e.call === 'expert' && e.detail === 'model')).toBe(true);
    sameEntryByEntry(index);
    sameEntryByEntry(depthFrom(file(), cards()).index);
    sameEntryByEntry({});
    // The packed form leaves out what is at its usual value: no field names, no false, no tag objects.
    const packed = JSON.stringify(packDepth(index));
    for (const w of ['placed', 'detail', 'dimension', 'pole', 'false', 'level', 'tags']) expect(packed, w).not.toContain(w);
  });

  test('a confirmed placement reaches the index, packs as P, and comes back; unset it adds nothing', () => {
    const f = file();
    Object.assign(entryOf(f, 'who-else-is-affected').in_full_when[0], { placement_from: 'model', placement_confirmed: true });
    Object.assign(entryOf(f, 'why-now').not_at_all_when[1], { placement_from: 'model' });
    const { index, problems } = depthFrom(f, cards());
    expect(problems).toEqual([]);
    const confirmed = index['who-else-is-affected'].filter((e) => e.placedConfirmed === true);
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0].placed).toBe(true);
    expect(index['why-now'].filter((e) => e.placed).every((e) => !('placedConfirmed' in e))).toBe(true);
    const packed = packDepth(index) as Record<string, string[][]>;
    expect(packed['who-else-is-affected'].filter((r) => r.includes('P')).every((r) => r.includes('p'))).toBe(true);
    expect(JSON.stringify(packed).match(/"P"/g)).toHaveLength(1);
    sameEntryByEntry(index);
    // Without the mark the packed form has no P, and an unplaced P is refused.
    expect(JSON.stringify(packDepth(depthFrom(file(), cards()).index))).not.toContain('"P"');
    expect(() => unpackDepth({ h: [['a', 'full', 'expert', '', 'P']] })).toThrow(/not placed/);
    expect(unpackDepth({ h: [['a', 'full', 'expert', '', 'p', 'P']] }).h[0]).toMatchObject({ placed: true, placedConfirmed: true });
  });

  test('packing and unpacking keep the new fields and leave them out where unset', () => {
    const { index } = depthFrom(file(), cards());
    const entries = Object.values(index).flat();
    expect(entries.some((e) => e.reworded === true)).toBe(true);
    expect(entries.some((e) => e.detailReworded === true)).toBe(true);
    expect(entries.some((e) => e.detail === 'confirmed')).toBe(true);
    sameEntryByEntry(index);
    // Packed, an entry carries a field only where it is set; a plain expert entry has the four fixed cells and nothing more.
    const packed = packDepth(index) as Record<string, string[][]>;
    const plain = packed['why-now'][1];
    expect(plain).toHaveLength(4);
    const kite = packed['offer-a-yes-if'][1];
    expect(kite.slice(4)).toEqual(['r']);
    const weir = packed['who-else-is-affected'][1];
    expect(weir.slice(4).sort()).toEqual(['R', 'd:confirmed']);
    // Nothing is packed that was not there: a confirmed call's usual detail is confirmed, so it is not marked.
    expect(kite).not.toContain('d:confirmed');
    for (const row of Object.values(packed).flat()) for (const cell of row.slice(4)) expect(['r', 'R', 'p', 'd:expert', 'd:confirmed', 'd:model']).toContain(cell);
    const json = JSON.stringify(packed);
    for (const w of ['reworded', 'detailReworded', 'true']) expect(json, w).not.toContain(w);
  });

  test('a flag naming no detail, and the bare old flag, are refused on unpack', () => {
    const good = packDepth(depthFrom(file(), cards()).index) as Record<string, string[][]>;
    const bad = JSON.parse(JSON.stringify(good)) as Record<string, string[][]>;
    bad['why-now'][1].push('d:someone');
    expect(() => unpackDepth(bad)).toThrow(/depth index/);
    const old = JSON.parse(JSON.stringify(good)) as Record<string, string[][]>;
    old['why-now'][1].push('d');
    expect(() => unpackDepth(old), 'the old bare flag is no longer a flag').toThrow(/depth index/);
  });

  test.skipIf(!existsSync(realFile))('packing and unpacking give back the same index on the real file', () => {
    const { index, problems } = realDepth();
    expect(problems).toEqual([]);
    expect(Object.keys(index).length).toBeGreaterThan(0);
    sameEntryByEntry(index);
    // Smaller than the index written out whole.
    expect(JSON.stringify(packDepth(index)).length).toBeLessThan(JSON.stringify(index).length / 2);
  });

  test.skipIf(!existsSync(realFile))('on the real file, every confirmed placement reaches the index, and through packing, as placedConfirmed', () => {
    const raw = JSON.parse(readFileSync(realFile, 'utf8')) as { depth: Record<string, unknown>[] };
    const confirmed = new Set(
      raw.depth.flatMap((d) => Object.values(d).filter(Array.isArray).flat())
        .filter((s: { placement_confirmed?: true }) => s && s.placement_confirmed === true)
        .map((s: { id: string }) => s.id),
    );
    const { index } = realDepth();
    const after = unpackDepth(packDepth(index));
    expect(confirmed.size, 'the file holds confirmed placements, so this test is not empty').toBeGreaterThan(0);
    // The index keys a statement by the app's id for it (appId), not the file's.
    const want = new Set([...confirmed].map(appId));
    const flagged = (ix: typeof index) =>
      new Set(Object.values(ix).flat().filter((e) => e.placedConfirmed === true).map((e) => e.id));
    for (const ix of [index, after]) expect(flagged(ix)).toEqual(want);
  });

  test('an unknown tag string or level in the packed form is refused, not guessed', () => {
    const good = packDepth(depthFrom(file(), cards()).index) as Record<string, string[][]>;
    expect(() => unpackDepth(good)).not.toThrow();
    const variants: [string, (e: string[]) => void][] = [
      ['an unknown level', (e) => (e[1] = 'halfway')],
      ['an unknown instead', (e) => (e[1] = 'none:shrug')],
      ['a tag of no dimension', (e) => (e[3] = 'mood:high')],
      ['a tag of no pole', (e) => (e[3] = 'stakes:medium')],
      ['a tag with no colon', (e) => (e[3] = 'stakes')],
      ['an unknown call', (e) => (e[2] = 'someone')],
      ['an unknown flag', (e) => e.push('maybe')],
      ['an empty id', (e) => (e[0] = '')],
    ];
    for (const [what, change] of variants) {
      const bad = JSON.parse(JSON.stringify(good)) as Record<string, string[][]>;
      change(bad['why-now'][1]);
      expect(() => unpackDepth(bad), what).toThrow(/depth index/);
    }
    expect(() => unpackDepth([]), 'not an object').toThrow(/depth index/);
    expect(() => unpackDepth({ 'why-now': 'x' }), 'not a list').toThrow(/depth index/);
  });
});

describe('the real file against the stored point\'s schema', () => {
  const root = join(import.meta.dirname, '..', '..', '..', 'cards');
  const realFile = join(root, ORCHESTRATION_FILE);
  test.skipIf(!existsSync(realFile))('every usable statement of the real file makes a point the schema accepts', () => {
    const compact = readdirSync(root).filter(isCardFile).map((n) => compactOf(CardSchema.parse(JSON.parse(readFileSync(join(root, n), 'utf8'))), n));
    const { index, prose, problems } = depthFrom(JSON.parse(readFileSync(realFile, 'utf8')), orchestrationCardsOf(compact));
    expect(problems).toEqual([]);
    let covered = 0;
    const refused: string[] = [];
    for (const habit of Object.keys(index)) {
      usable(index[habit]).forEach((e, n) => {
        const p = prose[habit][e.id];
        const kind = kindOf(e)!;
        // Built as the app builds a stored point's depth (engine/less-point.ts), from the target the picker would make of the entry.
        const target = {
          level: kind, statement: e.id, tags: e.tags, call: e.call, detail: e.detail, placed: e.placed,
          ...(e.reworded ? { reworded: true as const } : {}), ...(e.detailReworded ? { detailReworded: true as const } : {}),
        };
        covered++;
        let depth: unknown = null;
        try {
          depth = depthBlockOf(target, p);
        } catch {
          // a field the kind needs is missing: refused below
        }
        if (!PointDepthSchema.safeParse(depth).success) refused.push(`habit ${Object.keys(index).indexOf(habit)} ${e.level} entry ${index[habit].indexOf(e)} (usable #${n})`);
      });
    }
    expect(covered).toBeGreaterThan(0);
    expect(refused.length === 0 ? 'none' : `${refused.length} of ${covered} refused, the first: ${refused[0]}`).toBe('none');
    console.info(`real-file property test covered ${covered} usable entries`);
  });
});
