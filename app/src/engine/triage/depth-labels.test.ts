// The depth seed's fixed labels cover every value the seed names (draft triage, Task 19, carrying forward Task 13's minor): a value with
// no label would make `depthSeed` throw on a learner's issue. Each list is spelled as a Record over its type, so a value added to a type
// and not here stops the type check, and a label missing from DEPTH_SEED_LABELS fails the test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTEXT_POLES } from '@/content/context-poles';
import { DEPTH_SEED_LABELS } from './depth';
import { DRAFT_KINDS, PRODUCT_KINDS } from './topics';
import { SECTORS, type Audience, type DealContext, type DraftCall, type ProductCall, type ProductContext, type Triage } from './types';

const KINDS: Record<Triage['kind'], true> = { draft: true, product: true, question: true };
const SIDES: Record<DealContext['side'], true> = { customer: true, vendor: true, other: true };
const AUDIENCES: Record<Audience, true> = { consumer: true, business: true, both: true };
const STAGES: Record<NonNullable<ProductContext['stage']>, true> = { idea: true, building: true, about_to_launch: true };
const CALLS: Record<DraftCall | ProductCall, true> = { fight: true, trade: true, accept: true, let_go: true, fine: true, change: true, after_launch: true, hold: true };

test('every pole, sector, call, audience, stage, side, kind and area the seed names has a label', () => {
  const keys = [
    ...Object.keys(KINDS).map((k) => `intro.${k}`),
    ...Object.keys(SIDES).map((s) => `side.${s}`),
    ...Object.keys(AUDIENCES).map((a) => `audience.${a}`),
    ...Object.keys(STAGES).map((s) => `stage.${s}`),
    ...Object.keys(CALLS).map((c) => `call.${c}`),
    ...SECTORS.map((s) => `sector.${s}`),
    ...Object.entries(CONTEXT_POLES).flatMap(([d, poles]) => poles.map((p) => `pole.${d}.${p}`)),
    ...[...DRAFT_KINDS, ...PRODUCT_KINDS].map((a) => `area.${a}`),
  ];
  const missing = keys.filter((k) => typeof DEPTH_SEED_LABELS[k] !== 'string' || DEPTH_SEED_LABELS[k].trim() === '');
  expect(missing).toEqual([]);
}); // fails if a value the seed names has no label (depthSeed would throw on it)

test('the engine-written batch lines (M239, M240, M247) are marked Final by the lead, as copy-batch-13 is', () => {
  const src = readFileSync(join(import.meta.dirname, 'depth.ts'), 'utf8');
  const comment = src.slice(src.lastIndexOf('/**', src.indexOf('export const DEPTH_SEED_LABELS')), src.indexOf('export const DEPTH_SEED_LABELS'));
  expect(comment).toContain('Final: marked by the lead, 2026-12-07 (doc 65dc1564, rev 103; his words, "Yes, mark them all Final").');
  expect(src).not.toMatch(/Draft: for the lead/);
}); // fails if the status comment goes back to Draft
