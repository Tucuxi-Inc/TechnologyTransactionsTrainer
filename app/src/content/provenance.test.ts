import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';
import { compactOf } from '@/content/compact';
import { sourceLine } from '@/content/provenance';
import { HabitCardSchema, ProvenanceSchema } from '@/content/schema';
import type { Provenance } from '@/content/schema';
import { testContent } from '@/test-content';

const DRAFT = 'Draft, not yet reviewed by an expert.';
const EXPERT_ADDS = 'From an expert in technology transactions, with additions by an AI model.';
const RESEARCH_ADDS = 'From published research, with additions by an AI model.';

type Origin = Provenance['origin'];
const ROWS: { origin: Origin; additions: boolean; reviewed: boolean; adds: string | null }[] = [];
for (const origin of ['expert_work', 'research', 'model_drafted'] as const) {
  for (const additions of [false, true]) {
    for (const reviewed of [true, false]) {
      const adds = !additions ? null : origin === 'expert_work' ? EXPERT_ADDS : origin === 'research' ? RESEARCH_ADDS : null;
      ROWS.push({ origin, additions, reviewed, adds });
    }
  }
}

describe('sourceLine', () => {
  test('the source line for every combination of origin, additions and review', () => {
    expect(ROWS).toHaveLength(12);
    for (const { origin, additions, reviewed, adds } of ROWS) {
      const provenance: Provenance = { origin, reviewed, source_skill: 'MC1', model_additions: additions };
      const expected = ['From the habit card Harbor.', adds, reviewed ? null : DRAFT].filter(Boolean).join(' ');
      expect(sourceLine({ kind: 'habit', name: 'Harbor', provenance }), `${origin} additions=${additions} reviewed=${reviewed}`).toBe(expected);
    }
  });

  test('the sentences are spelled out for the two cases that carry an additions sentence', () => {
    const line = (origin: Origin, reviewed: boolean) => sourceLine({ kind: 'habit', name: 'Harbor', provenance: { origin, reviewed, source_skill: 'x', model_additions: true } });
    expect(line('expert_work', true)).toBe(`From the habit card Harbor. ${EXPERT_ADDS}`);
    expect(line('research', false)).toBe(`From the habit card Harbor. ${RESEARCH_ADDS} ${DRAFT}`);
    expect(line('model_drafted', false)).toBe(`From the habit card Harbor. ${DRAFT}`);
  });

  test('a topic card is named as a topic card', () => {
    expect(sourceLine({ kind: 'topic', name: 'Caps', provenance: { origin: 'expert_work', reviewed: true, source_skill: 'x' } })).toBe('From the topic card Caps.');
  });

  test('a card with no model_additions field reads exactly as it did before', () => {
    expect(sourceLine({ kind: 'habit', name: 'Harbor', provenance: { origin: 'expert_work', reviewed: true, source_skill: 'x' } })).toBe('From the habit card Harbor.');
    expect(sourceLine({ kind: 'habit', name: 'Harbor', provenance: { origin: 'model_drafted', reviewed: false, source_skill: 'x' } })).toBe(`From the habit card Harbor. ${DRAFT}`);
    const bundled = testContent().habits()[0];
    expect('model_additions' in bundled.provenance).toBe(false);
  });

  test('a compact card keeps model_additions, and its line is the full card\'s', () => {
    const full = testContent().habits()[0];
    const withAdds = HabitCardSchema.parse({ ...full, provenance: { ...full.provenance, origin: 'expert_work', model_additions: true } });
    const compact = compactOf(withAdds, 'x.json');
    expect(compact.provenance.model_additions).toBe(true);
    expect(sourceLine(compact)).toBe(sourceLine(withAdds));
    expect(sourceLine(compact)).toContain(EXPERT_ADDS);
  });
});

describe('the schema', () => {
  test('model_additions that is not a boolean is refused', () => {
    const base = { origin: 'expert_work', reviewed: true, source_skill: 'x' };
    expect(ProvenanceSchema.safeParse({ ...base, model_additions: 'yes' }).success).toBe(false);
    expect(ProvenanceSchema.safeParse({ ...base, model_additions: 1 }).success).toBe(false);
    expect(ProvenanceSchema.safeParse({ ...base, model_additions: null }).success).toBe(false);
    expect(ProvenanceSchema.safeParse({ ...base, model_additions: true }).success).toBe(true);
    expect(ProvenanceSchema.safeParse({ ...base, model_additions: false }).success).toBe(true);
    expect(ProvenanceSchema.safeParse(base).success).toBe(true);
  });
});

describe('the one place', () => {
  test('no component writes "Draft, not yet reviewed" itself', () => {
    const root = join(__dirname, '..', 'ui');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && readFileSync(path, 'utf8').includes('Draft, not yet reviewed')) hits.push(relative(root, path));
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });
});
